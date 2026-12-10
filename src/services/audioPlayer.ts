import { useSyncExternalStore } from 'react'
import { EPISODES, EPISODE_BY_ID, audioUrl } from '@/data/audio'
import { actions, flush, getState } from './store'
import { capability, embedded } from './platform'
import type { AudioEpisode } from '@/types'

/**
 * Lecteur audio global : un seul élément <audio>, hors de l'arbre React, pour que la lecture continue
 * pendant la navigation. La position est enregistrée en continu (clé légère) et consolidée dans l'état
 * de l'application à chaque pause, changement d'épisode ou fermeture de la page.
 */
export const RATES = [0.75, 1, 1.25, 1.5, 1.75, 2] as const
const POS_KEY = 'cfc-revision:audio-pos'
const DONE_MARGIN = 8 // secondes avant la fin à partir desquelles l'épisode compte comme écouté

export interface PlayerSnapshot {
  id: string | null
  playing: boolean
  loading: boolean
  time: number
  duration: number
  error: string | null
  /** File d'écoute : ordre dans lequel « suivant » et l'enchaînement automatique avancent. */
  queue: string[]
}

let snap: PlayerSnapshot = { id: null, playing: false, loading: false, time: 0, duration: 0, error: null, queue: [] }
const listeners = new Set<() => void>()
const emit = (patch: Partial<PlayerSnapshot>) => {
  snap = { ...snap, ...patch }
  listeners.forEach((l) => l())
}
export const usePlayer = <T,>(selector: (s: PlayerSnapshot) => T): T =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => selector(snap),
  )
export const getPlayer = () => snap
export const isAudioPlaying = () => snap.playing

let el: HTMLAudioElement | null = null
let lastLight = 0
let lastCommit = 0
let listened = 0 // secondes d'écoute réelle depuis le dernier ajout au temps de révision
let lastTick = 0

const saveLight = () => {
  if (!snap.id) return
  try {
    window.localStorage.setItem(POS_KEY, JSON.stringify({ id: snap.id, pos: Math.floor(snap.time), at: Date.now() }))
  } catch {
    /* stockage indisponible */
  }
}
const readLight = (): { id: string; pos: number } | null => {
  try {
    const raw = window.localStorage.getItem(POS_KEY)
    const v = raw ? JSON.parse(raw) : null
    return v && typeof v.id === 'string' && typeof v.pos === 'number' ? v : null
  } catch {
    return null
  }
}

/** Écrit la position dans l'état de l'application (sauvegarde locale et synchronisation). */
function commitProgress(done?: boolean) {
  if (!snap.id) return
  lastCommit = Date.now()
  saveLight()
  const prev = getState().audio.progress[snap.id]
  const pos = Math.round(done ? 0 : snap.time)
  if (!done && prev && prev.pos === pos) return
  actions.setAudioProgress(snap.id, pos, done ? true : undefined)
}

/** Position de reprise d'un épisode : la plus récente entre la clé légère et l'état enregistré. */
export function resumePosition(id: string): number {
  const light = readLight()
  const stored = getState().audio.progress[id]?.pos ?? 0
  const ep = EPISODE_BY_ID[id]
  const pos = light?.id === id ? Math.max(light.pos, 0) : stored
  return ep && pos > ep.duree - DONE_MARGIN ? 0 : pos
}

function ensure(): HTMLAudioElement {
  if (el) return el
  el = new Audio()
  el.preload = 'metadata'
  el.addEventListener('timeupdate', () => {
    if (!el) return
    const now = Date.now()
    if (snap.playing && lastTick) {
      const dt = (now - lastTick) / 1000
      if (dt > 0 && dt < 2) listened += dt
    }
    lastTick = now
    emit({ time: el.currentTime })
    if (now - lastLight > 5000) {
      lastLight = now
      saveLight()
    }
    if (listened >= 30) {
      // Le temps d'écoute réel compte comme temps de révision (indépendant de la vitesse de lecture).
      actions.addMinutes(Math.round((listened / 60) * 2) / 2)
      listened = 0
    }
    if (now - lastCommit > 30000) commitProgress()
    updatePositionState()
  })
  el.addEventListener('durationchange', () => el && Number.isFinite(el.duration) && emit({ duration: el.duration }))
  el.addEventListener('play', () => {
    lastTick = Date.now()
    emit({ playing: true, error: null })
    setPlaybackState('playing')
  })
  el.addEventListener('pause', () => {
    emit({ playing: false })
    setPlaybackState('paused')
    if (el && !el.ended) commitProgress()
  })
  el.addEventListener('waiting', () => emit({ loading: true }))
  el.addEventListener('canplay', () => emit({ loading: false }))
  el.addEventListener('playing', () => emit({ loading: false }))
  el.addEventListener('ended', () => {
    const id = snap.id
    if (!id) return
    const ep = EPISODE_BY_ID[id]
    commitProgress(true)
    emit({ time: 0 })
    try {
      window.localStorage.removeItem(POS_KEY)
    } catch {
      /* stockage indisponible */
    }
    if (ep) actions.log({ type: 'audio', ref: `audio:${id}`, label: `Écoute — ${ep.titre}`, comps: ep.comp ? [ep.comp] : [], tp: ep.tp, detail: 'Épisode écouté jusqu’au bout' })
    const nextId = getState().audio.autoplay ? nextOf(id) : null
    if (nextId) void play(nextId, { from: 0 })
    else emit({ playing: false, time: 0 })
  })
  el.addEventListener('error', () => {
    if (!snap.id) return
    emit({ playing: false, loading: false, error: embedded ? 'Audio indisponible dans cet affichage : ouvre la version en ligne de l’application.' : 'Le fichier audio n’a pas pu être chargé. Vérifie ta connexion, puis réessaie.' })
  })
  // À la fermeture ou au passage en arrière-plan : position consolidée et écrite tout de suite.
  const persistNow = () => {
    commitProgress()
    flush()
  }
  window.addEventListener('pagehide', persistNow)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') persistNow()
  })
  bindMediaSession()
  return el
}

// ───────────── Commandes du système (écran verrouillé, casque, montre) ─────────────
const ms = () => (typeof navigator !== 'undefined' && 'mediaSession' in navigator ? navigator.mediaSession : null)
const setPlaybackState = (s: MediaSessionPlaybackState) => {
  const m = ms()
  if (m) m.playbackState = s
}
function updatePositionState() {
  const m = ms()
  if (!m || !el || !Number.isFinite(el.duration) || !m.setPositionState) return
  try {
    m.setPositionState({ duration: el.duration, playbackRate: el.playbackRate, position: Math.min(el.currentTime, el.duration) })
  } catch {
    /* valeurs transitoires pendant un chargement */
  }
}
function bindMediaSession() {
  const m = ms()
  if (!m) return
  const on = (action: MediaSessionAction, fn: MediaSessionActionHandler) => {
    try {
      m.setActionHandler(action, fn)
    } catch {
      /* action non prise en charge par ce navigateur */
    }
  }
  on('play', () => void resume())
  on('pause', () => pause())
  on('seekbackward', (d) => skip(-(d.seekOffset ?? 15)))
  on('seekforward', (d) => skip(d.seekOffset ?? 15))
  on('seekto', (d) => typeof d.seekTime === 'number' && seek(d.seekTime))
  on('previoustrack', () => previous())
  on('nexttrack', () => next())
}
function setMetadata(ep: AudioEpisode) {
  const m = ms()
  if (!m || typeof MediaMetadata === 'undefined') return
  m.metadata = new MediaMetadata({ title: ep.titre, artist: 'CFC Révision', album: 'Formation audio — examen pratique' })
}

// ───────────── Commandes ─────────────
const nextOf = (id: string) => {
  const q = snap.queue.length ? snap.queue : EPISODES.map((e) => e.id)
  const i = q.indexOf(id)
  return i >= 0 && i < q.length - 1 ? q[i + 1] : null
}
const prevOf = (id: string) => {
  const q = snap.queue.length ? snap.queue : EPISODES.map((e) => e.id)
  const i = q.indexOf(id)
  return i > 0 ? q[i - 1] : null
}
export const hasNext = (s: PlayerSnapshot) => !!s.id && !!nextOfIn(s)
const nextOfIn = (s: PlayerSnapshot) => {
  const q = s.queue.length ? s.queue : EPISODES.map((e) => e.id)
  const i = s.id ? q.indexOf(s.id) : -1
  return i >= 0 && i < q.length - 1 ? q[i + 1] : null
}

/** Charge un épisode sans lancer la lecture (au retour dans l'application, par exemple). */
export function load(id: string, opts: { from?: number; queue?: string[] } = {}) {
  const ep = EPISODE_BY_ID[id]
  if (!ep) return false
  const a = ensure()
  if (snap.id && snap.id !== id) commitProgress()
  const from = opts.from ?? resumePosition(id)
  if (snap.id !== id) {
    a.src = audioUrl(ep)
    a.load()
  }
  a.playbackRate = getState().audio.rate
  const start = () => {
    try {
      a.currentTime = from
    } catch {
      /* métadonnées pas encore prêtes */
    }
  }
  if (a.readyState >= 1) start()
  else a.addEventListener('loadedmetadata', start, { once: true })
  emit({ id, time: from, duration: ep.duree, error: null, loading: false, queue: opts.queue ?? (snap.queue.includes(id) ? snap.queue : sameTypeQueue(ep)) })
  setMetadata(ep)
  return true
}

const sameTypeQueue = (ep: AudioEpisode) => EPISODES.filter((e) => e.type === ep.type).map((e) => e.id)

export async function play(id: string, opts: { from?: number; queue?: string[] } = {}) {
  const changed = snap.id !== id
  if (!load(id, opts)) return
  if (changed || !snap.playing) actions.pushAudioHistory(id)
  await resume()
}

export async function resume() {
  if (!snap.id) return
  const a = ensure()
  a.playbackRate = getState().audio.rate
  emit({ loading: a.readyState < 3 })
  try {
    await a.play()
  } catch (e) {
    // Lecture refusée (aucune interaction récente) ou fichier indisponible : l'état reste « en pause ».
    emit({ playing: false, loading: false, error: (e as DOMException)?.name === 'NotAllowedError' ? null : snap.error })
  }
}
export const pause = () => el?.pause()
export const toggle = () => (snap.playing ? pause() : void resume())

export function seek(t: number) {
  if (!el || !snap.id) return
  const max = Number.isFinite(el.duration) ? el.duration : snap.duration
  const v = Math.min(Math.max(0, t), Math.max(0, max - 0.25))
  try {
    el.currentTime = v
  } catch {
    /* métadonnées pas encore prêtes */
  }
  emit({ time: v })
  saveLight()
  updatePositionState()
}
export const skip = (delta: number) => seek((el?.currentTime ?? snap.time) + delta)

export function setRate(rate: number) {
  actions.setAudioPrefs({ rate })
  if (el) el.playbackRate = rate
  updatePositionState()
}
export function next() {
  const id = snap.id && nextOf(snap.id)
  if (id) void play(id, { from: 0 })
}
export function previous() {
  // Comme sur un lecteur habituel : revient d'abord au début, puis à l'épisode précédent.
  if (snap.time > 5) return seek(0)
  const id = snap.id && prevOf(snap.id)
  if (id) void play(id, { from: 0 })
  else seek(0)
}
export function close() {
  if (!el) return
  commitProgress()
  el.pause()
  el.removeAttribute('src')
  el.load()
  emit({ id: null, playing: false, time: 0, duration: 0, error: null, queue: [] })
  const m = ms()
  if (m) m.metadata = null
}

export type DownloadOutcome = 'started' | 'saved' | 'declined' | 'failed'
/** Télécharge le MP3 pour une écoute hors connexion dans l'application de son choix. */
export async function downloadEpisode(ep: AudioEpisode): Promise<DownloadOutcome> {
  const filename = `CFC-Revision_${ep.id}.mp3`
  if (embedded) {
    // Dans une page hébergée, le téléchargement direct est bloqué : on passe par la capacité de l'hôte.
    const dl = await capability<{ save(req: { filename: string; data: Blob }): Promise<{ status: string }> }>('downloads')
    if (!dl) return 'failed'
    try {
      const blob = await (await fetch(audioUrl(ep))).blob()
      const r = await dl.save({ filename, data: blob })
      return r.status === 'saved' ? 'saved' : 'declined'
    } catch {
      return 'failed'
    }
  }
  const a = document.createElement('a')
  a.href = audioUrl(ep)
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  return 'started'
}

/** Au démarrage : recharge (sans lecture) l'épisode interrompu lors de la dernière visite. */
export function restoreLastSession() {
  const light = readLight()
  if (light && EPISODE_BY_ID[light.id] && !snap.id) load(light.id)
}

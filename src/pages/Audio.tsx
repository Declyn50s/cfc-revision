import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, BookOpen, Check, CheckCircle2, Circle, ClipboardCheck, Clock, Download, Headphones, History, ListMusic, Pause, Play, Search, Star, Trash2 } from 'lucide-react'
import { AUDIO_TYPES, AUDIO_TYPE_LABEL, EPISODES, EPISODE_BY_ID, fmtLength, fmtSize, fmtTime, loadTranscript } from '@/data/audio'
import { COMPETENCES, COMP_BY_ID, DOMAINS, DOMAIN_BY_ID, TPS, isCompId } from '@/data/referentiel'
import { AutoplayToggle, RateSelect, SeekBar } from '@/components/audio/PlayerBar'
import { downloadEpisode, pause, play, resumePosition, skip, usePlayer } from '@/services/audioPlayer'
import { actions, useStore } from '@/services/store'
import { useDocumentTitle } from '@/hooks/useApp'
import { Chip, CompBadge, EmptyState, FavoriteButton, KindBadge, PageHeader, Section, Stat, TpBadge } from '@/components/shared/bits'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input, Select } from '@/components/ui/input'
import { ConfirmDialog } from '@/components/ui/dialog'
import { cn, fmtDateTime, norm } from '@/lib/utils'
import type { AudioCue, AudioEpisode, AudioType, DomainId, TpId } from '@/types'

const TP_DOMAINS: Record<TpId, DomainId[]> = { tp1: ['a', 'b'], tp2: ['c'], tp3: ['d'], tp4: ['e'], tp5: [] }
const domainsOf = (e: AudioEpisode): DomainId[] => (e.dco ? [e.dco] : e.comp ? [COMP_BY_ID[e.comp].domaine] : e.tp ? TP_DOMAINS[e.tp] : [])

function useDownload() {
  const [msg, setMsg] = useState<string | null>(null)
  useEffect(() => {
    if (!msg) return
    const t = window.setTimeout(() => setMsg(null), 4000)
    return () => window.clearTimeout(t)
  }, [msg])
  const run = async (ep: AudioEpisode) => {
    const r = await downloadEpisode(ep)
    setMsg(r === 'failed' ? 'Téléchargement impossible dans cet affichage.' : r === 'declined' ? 'Téléchargement annulé.' : r === 'saved' ? 'Fichier enregistré.' : `Téléchargement lancé (${fmtSize(ep.taille)}).`)
  }
  return { msg, run }
}

/** Bouton lecture/pause d'un épisode ; `queue` fixe l'ordre d'enchaînement. */
function PlayButton({ ep, queue, size = 'md' }: { ep: AudioEpisode; queue?: string[]; size?: 'md' | 'lg' }) {
  const active = usePlayer((s) => s.id === ep.id)
  const playing = usePlayer((s) => s.id === ep.id && s.playing)
  return (
    <button
      type="button"
      onClick={() => (playing ? pause() : void play(ep.id, { queue }))}
      aria-label={playing ? `Mettre en pause « ${ep.titre} »` : `Écouter « ${ep.titre} »`}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full',
        size === 'lg' ? 'size-14' : 'size-11',
        active ? 'bg-primary text-primary-foreground hover:bg-primary/90' : 'border bg-card text-foreground hover:border-primary hover:text-primary',
      )}
    >
      {playing ? <Pause className={size === 'lg' ? 'size-6' : 'size-4.5'} fill="currentColor" aria-hidden /> : <Play className={cn(size === 'lg' ? 'size-6' : 'size-4.5', 'translate-x-px')} fill="currentColor" aria-hidden />}
    </button>
  )
}

function EpisodeRow({ ep, queue, onDownload, when }: { ep: AudioEpisode; queue?: string[]; onDownload: (e: AudioEpisode) => void; when?: string }) {
  const prog = useStore((s) => s.audio.progress[ep.id])
  const live = usePlayer((s) => (s.id === ep.id ? Math.floor(s.time / 5) * 5 : -1))
  const pos = live >= 0 ? live : (prog?.pos ?? 0)
  const ratio = prog?.done && pos === 0 ? 1 : Math.min(1, pos / ep.duree)
  const started = pos > 0 || prog?.done
  return (
    <li className="flex items-start gap-3 rounded-lg border bg-card p-3 sm:items-center sm:gap-4 sm:p-4">
      <PlayButton ep={ep} queue={queue} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Link to={`/audio/episode/${ep.id}`} className="font-medium leading-snug hover:underline">
            {ep.titre}
          </Link>
          {prog?.done && (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-success">
              <CheckCircle2 className="size-3.5" aria-hidden /> Écouté
            </span>
          )}
        </div>
        <p className="mt-0.5 line-clamp-2 text-sm leading-5 text-muted-foreground">{ep.resume}</p>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1 tabular-nums">
            <Clock className="size-3.5" aria-hidden /> {fmtLength(ep.duree)}
          </span>
          <span>{AUDIO_TYPE_LABEL[ep.type]}</span>
          {ep.tp && <TpBadge tp={ep.tp} />}
          {ep.comp && <CompBadge comp={ep.comp} />}
          {when && <span>Écouté le {fmtDateTime(when)}</span>}
          {started && !prog?.done && pos > 0 && <span className="tabular-nums">Reprise à {fmtTime(pos)}</span>}
        </div>
        {started && (
          <div className="mt-2 h-1 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={`Progression d’écoute de « ${ep.titre} »`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(ratio * 100)}>
            <div className={cn('h-full rounded-full', prog?.done ? 'bg-success' : 'bg-primary')} style={{ width: `${ratio * 100}%` }} />
          </div>
        )}
      </div>
      <div className="flex shrink-0 flex-col items-center sm:flex-row">
        <FavoriteButton id={`audio:${ep.id}`} label={ep.titre} />
        <button
          type="button"
          onClick={() => onDownload(ep)}
          className="inline-flex size-9 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
          aria-label={`Télécharger le MP3 de « ${ep.titre} » (${fmtSize(ep.taille)})`}
          title={`Télécharger le MP3 · ${fmtSize(ep.taille)}`}
        >
          <Download className="size-4" />
        </button>
      </div>
    </li>
  )
}

const SubNav = () => (
  <nav aria-label="Formation audio" className="no-print mb-6 flex flex-wrap gap-2">
    <Link to="/audio" className="inline-flex h-9 items-center gap-2 rounded-md border bg-card px-3 text-sm font-medium hover:bg-muted">
      <ListMusic className="size-4" aria-hidden /> Bibliothèque
    </Link>
    <Link to="/audio/mes-ecoutes" className="inline-flex h-9 items-center gap-2 rounded-md border bg-card px-3 text-sm font-medium hover:bg-muted">
      <History className="size-4" aria-hidden /> Mes écoutes
    </Link>
  </nav>
)

function NothingGenerated() {
  return (
    <EmptyState icon={Headphones} title="Aucun épisode audio n’est encore disponible">
      Les scripts existent dans le dossier <code>audio-src/</code>, mais aucun fichier MP3 n’a été généré. Lance <code>python scripts/audio/generate.py</code> (voir le README).
    </EmptyState>
  )
}

// ───────────── Bibliothèque ─────────────
export function AudioLibrary() {
  useDocumentTitle('Formation audio')
  const [params, setParams] = useSearchParams()
  const progress = useStore((s) => s.audio.progress)
  const dl = useDownload()
  const type = (params.get('type') as AudioType | null) ?? null
  const dco = (params.get('dco') as DomainId | null) ?? null
  const tp = (params.get('tp') as TpId | null) ?? null
  const compParam = params.get('comp')
  const comp = compParam && isCompId(compParam) ? compParam : null
  const q = params.get('q') ?? ''
  const todo = params.get('reste') === '1'

  const setParam = (k: string, v: string | null) => {
    const next = new URLSearchParams(params)
    if (v) next.set(k, v)
    else next.delete(k)
    setParams(next, { replace: true })
  }

  const filtered = useMemo(() => {
    const terms = norm(q).split(/\s+/).filter(Boolean)
    return EPISODES.filter((e) => {
      if (type && e.type !== type) return false
      if (dco && !domainsOf(e).includes(dco)) return false
      if (tp && e.tp !== tp) return false
      if (comp && e.comp !== comp && !(e.type === 'cours' && e.dco === COMP_BY_ID[comp].domaine) && !(e.type !== 'cours' && e.type !== 'competence' && e.tp === COMP_BY_ID[comp].tp)) return false
      if (todo && progress[e.id]?.done) return false
      if (terms.length) {
        const hay = norm(`${e.titre} ${e.resume} ${e.comp ?? ''} ${e.tp ?? ''} ${e.chapitres.map((c) => c.titre).join(' ')}`)
        if (!terms.every((t) => hay.includes(t))) return false
      }
      return true
    })
  }, [type, dco, tp, comp, q, todo, progress])

  const totalSec = EPISODES.reduce((n, e) => n + e.duree, 0)
  const doneCount = EPISODES.filter((e) => progress[e.id]?.done).length
  const remaining = EPISODES.filter((e) => !progress[e.id]?.done).reduce((n, e) => n + e.duree, 0)
  const current = useMemo(
    () =>
      Object.entries(progress)
        .filter(([id, p]) => EPISODE_BY_ID[id] && !p.done && p.pos > 0)
        .sort((a, b) => b[1].at.localeCompare(a[1].at))
        .map(([id]) => EPISODE_BY_ID[id])[0],
    [progress],
  )
  const anyFilter = !!(type || dco || tp || comp || q || todo)

  if (!EPISODES.length)
    return (
      <>
        <PageHeader title="Formation audio" description="Révise en écoutant : dans les transports, en marchant ou à la maison." />
        <NothingGenerated />
      </>
    )

  return (
    <>
      <PageHeader
        title="Formation audio"
        description="Des cours et des podcasts à écouter dans les transports, en marchant ou à la maison : explications, exemples professionnels, mises en situation et conseils pour l’examen pratique."
        eyebrow={
          <>
            <KindBadge kind="pedagogique" />
            <span>Contenu original de révision, lu par une voix de synthèse — ce ne sont pas des documents officiels.</span>
          </>
        }
      />
      <SubNav />

      <Card className="mb-6">
        <CardContent className="grid grid-cols-2 gap-5 p-5 md:grid-cols-4">
          <Stat label="Épisodes" value={EPISODES.length} hint="tous téléchargeables en MP3" />
          <Stat label="Durée totale" value={fmtLength(totalSec)} />
          <Stat label="Écoutés" value={`${doneCount} / ${EPISODES.length}`} />
          <Stat label="Reste à écouter" value={remaining ? fmtLength(remaining) : '—'} />
        </CardContent>
      </Card>

      {current && !anyFilter && (
        <Section title="Reprendre l’écoute" className="mb-8">
          <ul>
            <EpisodeRow ep={current} onDownload={dl.run} />
          </ul>
        </Section>
      )}

      <div className="no-print mb-6 space-y-3 rounded-lg border bg-card p-4">
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filtrer par type">
          <Chip active={!type} onClick={() => setParam('type', null)}>
            Tout
          </Chip>
          {AUDIO_TYPES.map((t) => (
            <Chip key={t.id} active={type === t.id} onClick={() => setParam('type', type === t.id ? null : t.id)}>
              {t.pluriel}
            </Chip>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filtrer par domaine de compétences">
          <span className="w-20 text-xs font-medium text-muted-foreground">Domaine</span>
          {DOMAINS.map((d) => (
            <Chip key={d.id} active={dco === d.id} onClick={() => setParam('dco', dco === d.id ? null : d.id)}>
              <span title={d.titre}>DCO {d.id.toUpperCase()}</span>
            </Chip>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filtrer par tâche partielle">
          <span className="w-20 text-xs font-medium text-muted-foreground">Examen</span>
          {TPS.map((t) => (
            <Chip key={t.id} active={tp === t.id} onClick={() => setParam('tp', tp === t.id ? null : t.id)}>
              {t.id.toUpperCase()}
            </Chip>
          ))}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_1fr_auto]">
          <label className="relative block">
            <span className="sr-only">Rechercher un épisode</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input value={q} onChange={(e) => setParam('q', e.target.value || null)} placeholder="Rechercher un épisode…" className="pl-9" />
          </label>
          <label>
            <span className="sr-only">Filtrer par compétence</span>
            <Select value={comp ?? ''} onChange={(e) => setParam('comp', e.target.value || null)}>
              <option value="">Toutes les compétences</option>
              {COMPETENCES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.id} — {c.court}
                </option>
              ))}
            </Select>
          </label>
          <Chip active={todo} onClick={() => setParam('reste', todo ? null : '1')}>
            Non écoutés
          </Chip>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
          <p className="text-sm text-muted-foreground" role="status">
            {filtered.length} épisode{filtered.length > 1 ? 's' : ''} · {fmtLength(filtered.reduce((n, e) => n + e.duree, 0))}
            {anyFilter && (
              <button type="button" className="ml-3 font-medium text-primary underline underline-offset-2 hover:no-underline" onClick={() => setParams({}, { replace: true })}>
                Effacer les filtres
              </button>
            )}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <RateSelect />
            <AutoplayToggle withLabel />
          </div>
        </div>
      </div>

      {dl.msg && (
        <p role="status" className="mb-4 rounded-md border bg-accent px-3 py-2 text-sm text-accent-foreground">
          {dl.msg}
        </p>
      )}

      {!filtered.length ? (
        <EmptyState icon={Headphones} title="Aucun épisode ne correspond à ces filtres">
          Élargis ta recherche ou efface les filtres.
        </EmptyState>
      ) : (
        <div className="space-y-10">
          {AUDIO_TYPES.map((t) => {
            const list = filtered.filter((e) => e.type === t.id)
            if (!list.length) return null
            const queue = list.map((e) => e.id)
            const first = list.find((e) => !progress[e.id]?.done) ?? list[0]
            return (
              <section key={t.id} aria-labelledby={`aud-${t.id}`}>
                <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <h2 id={`aud-${t.id}`} className="text-lg font-semibold tracking-tight">
                      {t.pluriel} <span className="text-sm font-normal text-muted-foreground">· {list.length}</span>
                    </h2>
                    <p className="text-sm text-muted-foreground">{t.description}</p>
                  </div>
                  <Button variant="outline" size="sm" onClick={() => void play(first.id, { queue })}>
                    <Play /> Écouter à la suite
                  </Button>
                </div>
                <ul className="space-y-2.5">
                  {list.map((e) => (
                    <EpisodeRow key={e.id} ep={e} queue={queue} onDownload={dl.run} />
                  ))}
                </ul>
              </section>
            )
          })}
        </div>
      )}
    </>
  )
}

// ───────────── Mes écoutes ─────────────
export function AudioListening() {
  useDocumentTitle('Mes écoutes')
  const audio = useStore((s) => s.audio)
  const favorites = useStore((s) => s.favorites)
  const dl = useDownload()
  const [confirm, setConfirm] = useState(false)
  const inProgress = useMemo(
    () =>
      Object.entries(audio.progress)
        .filter(([id, p]) => EPISODE_BY_ID[id] && !p.done && p.pos > 0)
        .sort((a, b) => b[1].at.localeCompare(a[1].at))
        .map(([id]) => EPISODE_BY_ID[id]),
    [audio.progress],
  )
  const favs = favorites.filter((k) => k.startsWith('audio:')).map((k) => EPISODE_BY_ID[k.slice(6)]).filter(Boolean)
  const history = audio.history.filter((h) => EPISODE_BY_ID[h.id]).slice(0, 50)
  const done = EPISODES.filter((e) => audio.progress[e.id]?.done)

  return (
    <>
      <PageHeader title="Mes écoutes" description="Tes épisodes en cours, tes favoris et ton historique d’écoute. Tout est enregistré automatiquement dans ce navigateur." />
      <SubNav />
      {dl.msg && (
        <p role="status" className="mb-4 rounded-md border bg-accent px-3 py-2 text-sm text-accent-foreground">
          {dl.msg}
        </p>
      )}
      <div className="space-y-10">
        <Section title={`En cours · ${inProgress.length}`}>
          {inProgress.length ? (
            <ul className="space-y-2.5">
              {inProgress.map((e) => (
                <EpisodeRow key={e.id} ep={e} onDownload={dl.run} />
              ))}
            </ul>
          ) : (
            <EmptyState icon={Headphones} title="Aucun épisode en cours">
              Lance un épisode depuis la <Link className="text-primary underline" to="/audio">bibliothèque</Link> : ta position est mémorisée dès que tu mets en pause.
            </EmptyState>
          )}
        </Section>
        <Section title={`Favoris · ${favs.length}`}>
          {favs.length ? (
            <ul className="space-y-2.5">
              {favs.map((e) => (
                <EpisodeRow key={e.id} ep={e} queue={favs.map((x) => x.id)} onDownload={dl.run} />
              ))}
            </ul>
          ) : (
            <EmptyState icon={Star} title="Aucun épisode en favori">
              Utilise l’étoile d’un épisode pour le retrouver ici, par exemple ceux que tu veux réécouter la veille de l’examen.
            </EmptyState>
          )}
        </Section>
        <section aria-labelledby="hist-h">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <h2 id="hist-h" className="text-lg font-semibold tracking-tight">
              Historique d’écoute · {history.length}
            </h2>
            {history.length > 0 && (
              <Button variant="ghost" size="sm" onClick={() => setConfirm(true)}>
                <Trash2 /> Effacer l’historique
              </Button>
            )}
          </div>
          {history.length ? (
            <ul className="space-y-2.5">
              {history.map((h) => (
                <EpisodeRow key={h.id + h.at} ep={EPISODE_BY_ID[h.id]} onDownload={dl.run} when={h.at} />
              ))}
            </ul>
          ) : (
            <EmptyState icon={History} title="Ton historique est vide">
              Chaque épisode lancé apparaît ici, du plus récent au plus ancien.
            </EmptyState>
          )}
        </section>
        <p className="text-sm text-muted-foreground">
          Épisodes écoutés jusqu’au bout : {done.length} sur {EPISODES.length}.
        </p>
      </div>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Effacer l’historique d’écoute ?"
        description="La liste des épisodes lancés sera vidée. Ta progression dans chaque épisode et tes favoris sont conservés."
        confirmLabel="Effacer"
        onConfirm={() => actions.clearAudioHistory()}
      />
    </>
  )
}

// ───────────── Épisode et transcription ─────────────
function Transcript({ ep }: { ep: AudioEpisode }) {
  const [cues, setCues] = useState<AudioCue[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [follow, setFollow] = useState(true)
  const isCurrent = usePlayer((s) => s.id === ep.id)
  const playing = usePlayer((s) => s.id === ep.id && s.playing)
  const time = usePlayer((s) => (s.id === ep.id ? Math.floor(s.time * 2) / 2 : -1))
  const listRef = useRef<HTMLOListElement>(null)

  useEffect(() => {
    let alive = true
    setCues(null)
    setFailed(false)
    loadTranscript(ep.id).then(
      (c) => alive && setCues(c),
      () => alive && setFailed(true),
    )
    return () => {
      alive = false
    }
  }, [ep.id])

  const active = useMemo(() => {
    if (!cues || time < 0) return -1
    let lo = 0
    let hi = cues.length - 1
    let r = -1
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      if (cues[mid].t <= time + 0.05) {
        r = mid
        lo = mid + 1
      } else hi = mid - 1
    }
    return r
  }, [cues, time])

  useEffect(() => {
    if (!follow || !playing || active < 0) return
    const node = listRef.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)
    if (!node) return
    const r = node.getBoundingClientRect()
    const margin = window.innerHeight * 0.22
    if (r.top < margin || r.bottom > window.innerHeight - margin - 120) {
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      node.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' })
    }
  }, [active, follow, playing])

  if (failed) return <p className="text-sm text-muted-foreground">La transcription n’a pas pu être chargée.</p>
  if (!cues) return <p className="text-sm text-muted-foreground">Chargement de la transcription…</p>
  if (!cues.length) return <p className="text-sm text-muted-foreground">Aucune transcription n’est disponible pour cet épisode.</p>

  return (
    <>
      <div className="no-print mb-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">Clique sur un paragraphe pour reprendre la lecture à cet endroit.</p>
        <label className="inline-flex cursor-pointer items-center gap-2 text-sm">
          <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} className="size-4 accent-[hsl(var(--primary))]" />
          Suivre la lecture
        </label>
      </div>
      <ol ref={listRef} className="space-y-1">
        {cues.map((c, i) => {
          const on = isCurrent && i === active
          return (
            <li key={i} data-i={i}>
              <button
                type="button"
                onClick={() => void play(ep.id, { from: c.t })}
                aria-current={on ? 'true' : undefined}
                className={cn(
                  'group flex w-full items-start gap-3 rounded-md px-2.5 py-2 text-left',
                  on ? 'bg-accent text-accent-foreground' : 'hover:bg-muted',
                  c.k === 'head' && 'mt-4',
                )}
              >
                <span className={cn('mt-0.5 w-11 shrink-0 text-xs tabular-nums', on ? 'font-semibold' : 'text-muted-foreground')}>{fmtTime(c.t)}</span>
                <span className={cn('min-w-0 flex-1 leading-7', c.k === 'head' ? 'text-base font-semibold' : c.k === 'pause' ? 'text-sm italic text-muted-foreground' : 'text-[15px]', on && c.k === 'pause' && 'text-accent-foreground')}>
                  {c.text}
                </span>
              </button>
            </li>
          )
        })}
      </ol>
    </>
  )
}

export function AudioEpisodePage() {
  const { id = '' } = useParams()
  const ep = EPISODE_BY_ID[id]
  useDocumentTitle(ep ? ep.titre : 'Formation audio')
  const prog = useStore((s) => s.audio.progress[id])
  const isCurrent = usePlayer((s) => s.id === id)
  const playing = usePlayer((s) => s.id === id && s.playing)
  const time = usePlayer((s) => (s.id === id ? s.time : -1))
  const dl = useDownload()
  if (!ep) return <Navigate to="/audio" replace />

  const sameType = EPISODES.filter((e) => e.type === ep.type)
  const idx = sameType.findIndex((e) => e.id === ep.id)
  const prev = sameType[idx - 1]
  const nextEp = sameType[idx + 1]
  const queue = sameType.map((e) => e.id)
  const resumeAt = isCurrent ? time : resumePosition(ep.id)
  const domain = ep.dco ? DOMAIN_BY_ID[ep.dco] : undefined
  const comp = ep.comp ? COMP_BY_ID[ep.comp] : undefined

  return (
    <>
      <Link to="/audio" className="no-print mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Bibliothèque audio
      </Link>
      <PageHeader
        title={ep.titre}
        description={ep.resume}
        eyebrow={
          <>
            <span className="font-medium text-foreground">{AUDIO_TYPE_LABEL[ep.type]}</span>
            {ep.tp && <TpBadge tp={ep.tp} />}
            {ep.comp && <CompBadge comp={ep.comp} />}
            {domain && <span>Domaine {domain.id.toUpperCase()}</span>}
            <KindBadge kind="pedagogique" />
          </>
        }
        actions={<FavoriteButton id={`audio:${ep.id}`} label={ep.titre} className="border" />}
      />

      <Card className="mb-8">
        <CardContent className="p-5">
          <div className="flex flex-wrap items-center gap-4">
            <PlayButton ep={ep} queue={queue} size="lg" />
            <div className="min-w-0 flex-1">
              <p className="font-medium">
                {playing ? 'Lecture en cours' : prog?.done && resumeAt < 1 ? 'Réécouter l’épisode' : resumeAt > 1 ? `Reprendre à ${fmtTime(resumeAt)}` : 'Écouter l’épisode'}
              </p>
              <p className="text-sm tabular-nums text-muted-foreground">
                {fmtLength(ep.duree)} · {ep.mots.toLocaleString('fr-CH')} mots · MP3 {fmtSize(ep.taille)}
                {prog?.done && (
                  <span className="ml-2 inline-flex items-center gap-1 font-medium text-success">
                    <CheckCircle2 className="size-3.5" aria-hidden /> Écouté
                  </span>
                )}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <RateSelect />
              <AutoplayToggle withLabel />
            </div>
          </div>
          {isCurrent && (
            <div className="mt-4 flex items-center gap-3">
              <span className="w-12 text-right text-xs tabular-nums text-muted-foreground">{fmtTime(Math.max(0, time))}</span>
              <SeekBar time={Math.max(0, time)} duration={ep.duree} className="flex-1" />
              <span className="w-12 text-xs tabular-nums text-muted-foreground">{fmtTime(ep.duree)}</span>
            </div>
          )}
          <div className="no-print mt-4 flex flex-wrap items-center gap-2 border-t pt-4">
            {isCurrent && (
              <>
                <Button variant="outline" size="sm" onClick={() => skip(-15)}>
                  − 15 s
                </Button>
                <Button variant="outline" size="sm" onClick={() => skip(15)}>
                  + 15 s
                </Button>
              </>
            )}
            <Button variant="outline" size="sm" onClick={() => dl.run(ep)}>
              <Download /> Télécharger le MP3
            </Button>
            <Button variant="ghost" size="sm" onClick={() => actions.setAudioDone(ep.id, !prog?.done)} aria-pressed={!!prog?.done}>
              {prog?.done ? <Circle /> : <Check />} {prog?.done ? 'Marquer comme non écouté' : 'Marquer comme écouté'}
            </Button>
          </div>
          {dl.msg && (
            <p role="status" className="mt-3 text-sm text-muted-foreground">
              {dl.msg}
            </p>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <Section title="Transcription" id="transcription">
          <Transcript ep={ep} />
        </Section>
        <aside className="space-y-6 lg:sticky lg:top-20 lg:self-start">
          {ep.chapitres.length > 0 && (
            <div>
              <h2 className="mb-2 text-sm font-semibold uppercase tracking-wider text-muted-foreground">Chapitres</h2>
              <ol className="space-y-0.5">
                {ep.chapitres.map((c, i) => {
                  const end = ep.chapitres[i + 1]?.t ?? ep.duree
                  const on = isCurrent && time >= c.t && time < end
                  return (
                    <li key={c.t}>
                      <button type="button" onClick={() => void play(ep.id, { from: c.t, queue })} className={cn('flex w-full items-baseline gap-2 rounded-md px-2 py-1.5 text-left text-sm', on ? 'bg-accent font-medium text-accent-foreground' : 'hover:bg-muted')}>
                        <span className="w-10 shrink-0 text-xs tabular-nums text-muted-foreground">{fmtTime(c.t)}</span>
                        <span>{c.titre}</span>
                      </button>
                    </li>
                  )
                })}
              </ol>
            </div>
          )}
          <div>
            <h2 className="mb-2 text-sm font-semibold uppercase tracking-wider text-muted-foreground">Pour aller plus loin</h2>
            <ul className="space-y-1.5 text-sm">
              {comp && (
                <li>
                  <Link to={`/apprendre/${comp.tp}/${comp.id}`} className="inline-flex items-center gap-2 text-primary hover:underline">
                    <BookOpen className="size-4" aria-hidden /> Leçon {comp.id} — {comp.court}
                  </Link>
                </li>
              )}
              {ep.tp && (
                <li>
                  <Link to={`/apprendre/${ep.tp}`} className="inline-flex items-center gap-2 text-primary hover:underline">
                    <BookOpen className="size-4" aria-hidden /> Espace {ep.tp.toUpperCase()}
                  </Link>
                </li>
              )}
              {ep.tp && ep.tp !== 'tp5' && (
                <li>
                  <Link to={`/entrainement/cas?tp=${ep.tp}`} className="inline-flex items-center gap-2 text-primary hover:underline">
                    <ClipboardCheck className="size-4" aria-hidden /> Cas pratiques {ep.tp.toUpperCase()}
                  </Link>
                </li>
              )}
              <li>
                <Link to="/ressources/documents" className="inline-flex items-center gap-2 text-primary hover:underline">
                  <BookOpen className="size-4" aria-hidden /> Documents officiels de référence
                </Link>
              </li>
            </ul>
          </div>
          <p className="text-xs leading-5 text-muted-foreground">
            Texte original rédigé pour la révision, lu par une voix de synthèse. Les situations et les entreprises sont fictives. Pour toute règle d’examen, la directive et ta convocation font foi.
          </p>
        </aside>
      </div>

      <nav aria-label="Épisodes voisins" className="no-print mt-10 flex flex-wrap justify-between gap-3 border-t pt-6">
        {prev ? (
          <Link to={`/audio/episode/${prev.id}`} className="inline-flex max-w-full items-center gap-2 rounded-md border bg-card px-3 py-2 text-sm hover:bg-muted">
            <ArrowLeft className="size-4 shrink-0" aria-hidden /> <span className="truncate">{prev.titre}</span>
          </Link>
        ) : (
          <span />
        )}
        {nextEp && (
          <Link to={`/audio/episode/${nextEp.id}`} className="inline-flex max-w-full items-center gap-2 rounded-md border bg-card px-3 py-2 text-sm hover:bg-muted">
            <span className="truncate">{nextEp.titre}</span> <ArrowRight className="size-4 shrink-0" aria-hidden />
          </Link>
        )}
      </nav>
    </>
  )
}

/** Encart « À écouter » réutilisé dans les leçons et les espaces TP. */
export function ListenCard({ episodes, title = 'À écouter' }: { episodes: AudioEpisode[]; title?: string }) {
  const dl = useDownload()
  if (!episodes.length) return null
  return (
    <section aria-label={title} className="no-print mb-8">
      <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold tracking-tight">
        <Headphones className="size-5 text-primary" aria-hidden /> {title}
      </h2>
      <ul className="space-y-2.5">
        {episodes.map((e) => (
          <EpisodeRow key={e.id} ep={e} queue={episodes.map((x) => x.id)} onDownload={dl.run} />
        ))}
      </ul>
      {dl.msg && (
        <p role="status" className="mt-2 text-sm text-muted-foreground">
          {dl.msg}
        </p>
      )}
    </section>
  )
}

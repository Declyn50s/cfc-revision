import manifest from './manifest.json'
import type { AudioCue, AudioEpisode, AudioType, CompId, DomainId, TpId } from '@/types'

/**
 * Catalogue de la formation audio.
 * `manifest.json` et `transcripts.json` sont écrits par `scripts/audio/generate.py` à partir des scripts de `audio-src/` :
 * seuls les épisodes dont le MP3 a réellement été généré y figurent.
 */
export const EPISODES = (manifest as AudioEpisode[]).slice().sort((a, b) => a.ordre - b.ordre)
export const EPISODE_BY_ID: Record<string, AudioEpisode> = Object.fromEntries(EPISODES.map((e) => [e.id, e]))

export const AUDIO_TYPES: { id: AudioType; label: string; pluriel: string; description: string }[] = [
  { id: 'cours', label: 'Cours', pluriel: 'Cours par domaine', description: 'Un cours complet par domaine de compétences opérationnelles (A à E).' },
  { id: 'competence', label: 'Compétence', pluriel: 'Épisodes par compétence', description: 'Un épisode par compétence opérationnelle, de a1 à e4.' },
  { id: 'tp', label: 'Tâche partielle', pluriel: 'Tâches partielles de l’examen', description: 'Déroulement officiel, critères et stratégie pour chaque TP.' },
  { id: 'simulation', label: 'Simulation', pluriel: 'Simulations d’examen oral', description: 'Cas d’entraînement avec temps de réflexion et réponses modèles.' },
  { id: 'methode', label: 'Méthode', pluriel: 'Méthodes et erreurs à éviter', description: 'Préparation, structure des réponses, questions des experts, révision.' },
]
export const AUDIO_TYPE_LABEL = Object.fromEntries(AUDIO_TYPES.map((t) => [t.id, t.label])) as Record<AudioType, string>

export const episodesOfComp = (comp: CompId) => EPISODES.filter((e) => e.comp === comp)
export const episodesOfTp = (tp: TpId) => EPISODES.filter((e) => e.tp === tp && (e.type === 'tp' || e.type === 'simulation'))
export const courseOfDomain = (d: DomainId) => EPISODES.find((e) => e.type === 'cours' && e.dco === d)

/** Adresse du MP3, relative à la page : fonctionne sur GitHub Pages, en local et dans une page hébergée. */
declare const __AUDIO_BASE__: string
export const audioUrl = (e: AudioEpisode) => new URL(e.fichier, __AUDIO_BASE__ || document.baseURI).toString()

let cache: Promise<Record<string, AudioCue[]>> | null = null
/** Les transcriptions sont chargées à la demande : elles n'alourdissent pas l'ouverture de l'application. */
export const loadTranscript = (id: string): Promise<AudioCue[]> => {
  cache ??= import('./transcripts.json').then((m) => m.default as unknown as Record<string, AudioCue[]>)
  return cache.then((all) => all[id] ?? [])
}

export const fmtLength = (sec: number) => {
  const m = Math.max(1, Math.round(sec / 60))
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`
}
export const fmtTime = (sec: number) => {
  const s = Math.max(0, Math.floor(sec))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`
}
export const fmtSize = (bytes: number) => `${(bytes / 1048576).toFixed(1).replace('.', ',')} Mo`

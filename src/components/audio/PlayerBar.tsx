import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertCircle, Captions, Download, Loader2, Pause, Play, Repeat, RotateCcw, RotateCw, SkipBack, SkipForward, X } from 'lucide-react'
import { EPISODE_BY_ID, AUDIO_TYPE_LABEL, fmtTime } from '@/data/audio'
import { RATES, close, downloadEpisode, hasNext, next, previous, restoreLastSession, seek, setRate, skip, toggle, usePlayer } from '@/services/audioPlayer'
import { actions, useStore } from '@/services/store'
import { cn } from '@/lib/utils'

const iconBtn = 'inline-flex size-10 shrink-0 items-center justify-center rounded-full text-foreground/80 hover:bg-muted hover:text-foreground disabled:opacity-40 disabled:hover:bg-transparent'

export const rateLabel = (r: number) => `${String(r).replace('.', ',')}×`

/** Curseur de position, utilisable au clavier (flèches) et au doigt. */
export function SeekBar({ time, duration, className, id }: { time: number; duration: number; className?: string; id?: string }) {
  const [drag, setDrag] = useState<number | null>(null)
  const value = drag ?? time
  const max = Math.max(1, Math.floor(duration))
  return (
    <input
      id={id}
      type="range"
      min={0}
      max={max}
      step={1}
      value={Math.min(max, Math.floor(value))}
      onChange={(e) => setDrag(Number(e.target.value))}
      onPointerUp={() => {
        if (drag !== null) seek(drag)
        setDrag(null)
      }}
      onKeyUp={() => {
        if (drag !== null) seek(drag)
        setDrag(null)
      }}
      onBlur={() => {
        if (drag !== null) seek(drag)
        setDrag(null)
      }}
      aria-label="Position dans l’épisode"
      aria-valuetext={`${fmtTime(value)} sur ${fmtTime(duration)}`}
      className={cn('audio-range', className)}
      style={{ ['--p' as string]: `${(Math.min(value, max) / max) * 100}%` }}
    />
  )
}

export function RateSelect({ className }: { className?: string }) {
  const rate = useStore((s) => s.audio.rate)
  return (
    <label className={cn('relative inline-flex', className)}>
      <span className="sr-only">Vitesse de lecture</span>
      <select
        value={rate}
        onChange={(e) => setRate(Number(e.target.value))}
        className="h-9 cursor-pointer appearance-none rounded-full border bg-card px-3 text-center text-[13px] font-semibold tabular-nums hover:bg-muted"
        title="Vitesse de lecture"
      >
        {RATES.map((r) => (
          <option key={r} value={r}>
            {rateLabel(r)}
          </option>
        ))}
      </select>
    </label>
  )
}

export function AutoplayToggle({ withLabel = false }: { withLabel?: boolean }) {
  const on = useStore((s) => s.audio.autoplay)
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => actions.setAudioPrefs({ autoplay: !on })}
      title={on ? 'Lecture automatique de l’épisode suivant : activée' : 'Lecture automatique de l’épisode suivant : désactivée'}
      className={cn(withLabel ? 'inline-flex h-9 items-center gap-2 rounded-full border px-3 text-[13px] font-medium' : iconBtn, on ? 'text-primary' : 'text-muted-foreground', withLabel && (on ? 'border-primary/40 bg-accent' : 'bg-card'))}
    >
      <Repeat className="size-4" aria-hidden />
      {withLabel ? <span>Enchaîner les épisodes</span> : <span className="sr-only">Lecture automatique de l’épisode suivant</span>}
    </button>
  )
}

/** Lecteur persistant : reste affiché en bas de l'écran pendant toute la navigation. */
export function PlayerBar() {
  const p = usePlayer((s) => s)
  const ep = p.id ? EPISODE_BY_ID[p.id] : undefined
  const [dl, setDl] = useState<string | null>(null)

  useEffect(() => {
    restoreLastSession()
  }, [])
  useEffect(() => {
    document.documentElement.classList.toggle('has-player', !!ep)
    return () => document.documentElement.classList.remove('has-player')
  }, [ep])
  useEffect(() => {
    if (!dl) return
    const t = window.setTimeout(() => setDl(null), 4000)
    return () => window.clearTimeout(t)
  }, [dl])

  if (!ep) return null
  const duration = p.duration || ep.duree
  const onDownload = async () => {
    const r = await downloadEpisode(ep)
    setDl(r === 'failed' ? 'Téléchargement impossible ici.' : r === 'declined' ? 'Téléchargement annulé.' : r === 'saved' ? 'Fichier enregistré.' : 'Téléchargement lancé.')
  }

  return (
    <section aria-label="Lecteur audio" className="no-print fixed inset-x-0 bottom-0 z-30 border-t bg-card/95 shadow-[0_-4px_24px_-12px_rgb(0_0_0/0.25)] backdrop-blur lg:left-72">
      <SeekBar time={p.time} duration={duration} className="absolute inset-x-0 -top-[7px] w-full" />
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-3 gap-y-1 px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-3 sm:px-5 lg:flex-nowrap">
        <div className="order-1 flex min-w-0 flex-1 items-center gap-3 lg:max-w-[38%]">
          <div className="min-w-0 flex-1">
            <Link to={`/audio/episode/${ep.id}`} className="block truncate text-sm font-semibold hover:underline" title={ep.titre}>
              {ep.titre}
            </Link>
            <p className="truncate text-xs tabular-nums text-muted-foreground" aria-live="off">
              {p.error ? (
                <span className="inline-flex items-center gap-1 text-destructive">
                  <AlertCircle className="size-3.5" aria-hidden /> {p.error}
                </span>
              ) : (
                <>
                  {AUDIO_TYPE_LABEL[ep.type]} · {fmtTime(p.time)} / {fmtTime(duration)}
                </>
              )}
            </p>
          </div>
        </div>

        <div className="order-3 flex w-full items-center justify-center gap-1 sm:gap-2 lg:order-2 lg:w-auto">
          <button type="button" className={cn(iconBtn, 'hidden sm:inline-flex')} onClick={previous} aria-label="Début de l’épisode ou épisode précédent" title="Précédent">
            <SkipBack className="size-4.5" />
          </button>
          <button type="button" className={iconBtn} onClick={() => skip(-15)} aria-label="Reculer de 15 secondes" title="Reculer de 15 s">
            <span className="relative flex items-center justify-center">
              <RotateCcw className="size-6" aria-hidden />
              <span className="absolute text-[8px] font-bold leading-none" aria-hidden>
                15
              </span>
            </span>
          </button>
          <button
            type="button"
            onClick={toggle}
            aria-label={p.playing ? 'Mettre en pause' : 'Lire'}
            className="mx-1 inline-flex size-12 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm hover:bg-primary/90"
          >
            {p.loading && p.playing ? <Loader2 className="size-5 animate-spin" aria-hidden /> : p.playing ? <Pause className="size-5" fill="currentColor" aria-hidden /> : <Play className="size-5 translate-x-0.5" fill="currentColor" aria-hidden />}
          </button>
          <button type="button" className={iconBtn} onClick={() => skip(15)} aria-label="Avancer de 15 secondes" title="Avancer de 15 s">
            <span className="relative flex items-center justify-center">
              <RotateCw className="size-6" aria-hidden />
              <span className="absolute text-[8px] font-bold leading-none" aria-hidden>
                15
              </span>
            </span>
          </button>
          <button type="button" className={iconBtn} onClick={next} disabled={!hasNext(p)} aria-label="Épisode suivant" title="Suivant">
            <SkipForward className="size-4.5" />
          </button>
          <RateSelect className="ml-1 lg:hidden" />
        </div>

        <div className="order-2 flex items-center gap-1 lg:order-3 lg:flex-1 lg:justify-end">
          <RateSelect className="hidden lg:inline-flex" />
          <span className="hidden sm:inline-flex">
            <AutoplayToggle />
          </span>
          <Link to={`/audio/episode/${ep.id}`} className={cn(iconBtn, 'hidden sm:inline-flex')} aria-label="Afficher la transcription" title="Transcription">
            <Captions className="size-4.5" />
          </Link>
          <button type="button" className={cn(iconBtn, 'hidden sm:inline-flex')} onClick={onDownload} aria-label={`Télécharger le MP3 de « ${ep.titre} »`} title="Télécharger le MP3">
            <Download className="size-4.5" />
          </button>
          <button type="button" className={iconBtn} onClick={close} aria-label="Fermer le lecteur" title="Fermer le lecteur">
            <X className="size-4.5" />
          </button>
        </div>
      </div>
      <p role="status" className="sr-only">
        {dl ?? ''}
      </p>
      {dl && <p className="pointer-events-none absolute -top-10 right-3 rounded-md border bg-card px-3 py-1.5 text-xs shadow">{dl}</p>}
    </section>
  )
}

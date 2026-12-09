#!/usr/bin/env python3
"""
Génération des épisodes audio de CFC Révision.

Lit les scripts de `audio-src/*.md`, synthétise la voix avec le modèle libre Kokoro (voix française
« ff_siwis », exécution locale, aucune clé API, aucun coût à l'écoute) et produit :
  - public/audio/<id>.mp3                 un fichier MP3 mono par épisode
  - src/data/audio/manifest.json          métadonnées (titre, durée, taille, chapitres)
  - src/data/audio/transcripts.json       transcription synchronisée, paragraphe par paragraphe

Installation (une fois) :
  pip install kokoro-onnx soundfile numpy
  # ffmpeg doit être installé ; puis télécharger les deux fichiers du modèle :
  B=https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0
  curl -L -o scripts/audio/kokoro-v1.0.fp16.onnx $B/kokoro-v1.0.fp16.onnx
  curl -L -o scripts/audio/voices-v1.0.bin      $B/voices-v1.0.bin

Utilisation :
  python scripts/audio/generate.py              # génère ce qui manque ou a changé
  python scripts/audio/generate.py --check      # contrôle la prononciation, sans rien générer
  python scripts/audio/generate.py --only tp-1  # un seul épisode
  python scripts/audio/generate.py --watch      # reste actif et traite les nouveaux scripts

Format d'un script : un en-tête « clé: valeur », une ligne « --- », puis le texte.
  ## Titre        → chapitre (affiché, et lu à voix haute)
  [pause 30]      → silence de 30 secondes (temps de réflexion)
  paragraphe      → un bloc de la transcription synchronisée
"""
import argparse, fcntl, hashlib, json, os, re, subprocess, sys, tempfile, time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / 'audio-src'
OUT = ROOT / 'public' / 'audio'
DATA = ROOT / 'src' / 'data' / 'audio'
MODEL_DIR = Path(os.environ.get('KOKORO_DIR', Path(__file__).parent))
VOICE, LANG, SPEED, BITRATE, SR = 'ff_siwis', 'fr-fr', 1.0, '40k', 24000
VERSION = 'kokoro-v1.0-fp16|ff_siwis|1.0|40k|v2'
GAP_PARA, GAP_HEAD = 0.55, 0.9

# ───────────── Prononciation ─────────────
# Le texte affiché garde les sigles ; le texte lu les épelle ou les remplace.
SPEAK = [
    (r'[«»“”]', ''), (r'\s[—–]\s', ', '), (r'…', '.'), (r'’', "'"),
    (r'\bTP\s?([1-5])\b', r'T P \1'), (r'\bTP\b', 'T P'),
    (r'\bDCO\b', 'D C O'), (r'\bCIFC\b', 'C I F C'), (r'\bPDCA\b', 'P D C A'), (r'\bCFC\b', 'C F C'),
    (r'\bCRM\b', 'C R M'), (r'\bERP\b', 'E R P'), (r'\bTVA\b', 'T V A'), (r'\bGED\b', 'G E D'), (r'\bLPD\b', 'L P D'),
    (r'\bPV\b', 'procès-verbal'), (r'\bRH\b', 'ressources humaines'), (r'\bPME\b', 'P M E'), (r'\bSA\b', 'S A'),
    (r'\bSMART\b', 'smarte'), (r'\bSTAR\b', 'stare'), (r'\bSWOT\b', 'souote'), (r'\bAIDA\b', 'aïda'),
    (r'\bQR-facture', 'Q R facture'), (r'\b([a-e])([1-6])\b', r'\1 \2'),
    (r'(\d),(\d)', r'\1 virgule \2'), (r'\s?%', ' pour cent'), (r'\bn°\s?', 'numéro '), (r'\bCHF\b', 'francs'),
    (r'-e-s\b', 's'), (r'\s+', ' '),
]

ALLOW_EN = {'marketing'}  # emprunts dont la prononciation anglaise est correcte en français

def speak(text: str) -> str:
    for pat, rep in SPEAK:
        text = re.sub(pat, rep, text)
    return text.strip()

# ───────────── Lecture des scripts ─────────────
def parse(path: Path):
    raw = path.read_text(encoding='utf-8')
    head, _, body = raw.partition('\n---\n')
    meta = {}
    for line in head.splitlines():
        if ':' in line:
            k, v = line.split(':', 1)
            meta[k.strip()] = v.strip()
    blocks = []
    for chunk in re.split(r'\n\s*\n', body.strip()):
        chunk = ' '.join(l.strip() for l in chunk.strip().splitlines())
        if not chunk:
            continue
        m = re.fullmatch(r'\[pause (\d+)\]', chunk)
        if m:
            blocks.append({'kind': 'pause', 'sec': int(m.group(1))})
        elif chunk.startswith('## '):
            blocks.append({'kind': 'head', 'text': chunk[3:].strip()})
        else:
            blocks.append({'kind': 'para', 'text': chunk})
    for k in ('id', 'type', 'titre', 'resume', 'ordre'):
        if k not in meta:
            raise SystemExit(f'{path.name} : en-tête « {k} » manquant')
    return meta, blocks, hashlib.sha1((VERSION + raw).encode()).hexdigest()[:12]

def load_json(p, default):
    try:
        return json.loads(p.read_text(encoding='utf-8'))
    except Exception:
        return default

def save_json(p, obj):
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix(f'.{os.getpid()}.tmp')
    tmp.write_text(json.dumps(obj, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    tmp.replace(p)

# ───────────── Synthèse ─────────────
_kokoro = None
def engine():
    global _kokoro
    if _kokoro is None:
        from kokoro_onnx import Kokoro
        model = MODEL_DIR / 'kokoro-v1.0.fp16.onnx'
        if not model.exists():
            raise SystemExit(f'Modèle introuvable : {model} (voir l’en-tête de ce script)')
        _kokoro = Kokoro(str(model), str(MODEL_DIR / 'voices-v1.0.bin'))
    return _kokoro

def synth(text: str):
    import numpy as np
    parts = []
    # Phrase par phrase : diction plus régulière et aucun dépassement de la longueur maximale du modèle.
    for sent in re.findall(r'[^.!?:;]+[.!?:;]*', speak(text)):
        sent = sent.strip()
        if len(re.sub(r'[\W_]', '', sent)) < 2:
            continue
        samples, sr = engine().create(sent, voice=VOICE, speed=SPEED, lang=LANG)
        assert sr == SR
        parts.append(samples.astype('float32'))
        parts.append(np.zeros(int(SR * (0.32 if sent[-1] in '.!?' else 0.18)), dtype='float32'))
    return np.concatenate(parts[:-1]) if parts else np.zeros(1, dtype='float32')

def build(meta, blocks, digest):
    import numpy as np, soundfile as sf
    audio, cues, chapters, t = [], [], [], 0.0
    def push(samples):
        nonlocal t
        audio.append(samples)
        t += len(samples) / SR
    push(np.zeros(int(SR * 0.4), dtype='float32'))
    for b in blocks:
        if b['kind'] == 'pause':
            cues.append({'t': round(t, 2), 'text': f'Temps de réflexion : {b["sec"]} secondes.', 'k': 'pause'})
            push(np.zeros(SR * b['sec'], dtype='float32'))
            continue
        if b['kind'] == 'head':
            chapters.append({'t': round(t, 2), 'titre': b['text']})
            cues.append({'t': round(t, 2), 'text': b['text'], 'k': 'head'})
            push(synth(b['text'] + '.'))
            push(np.zeros(int(SR * GAP_HEAD), dtype='float32'))
            continue
        cues.append({'t': round(t, 2), 'text': b['text']})
        push(synth(b['text']))
        push(np.zeros(int(SR * GAP_PARA), dtype='float32'))
    samples = np.concatenate(audio)
    peak = float(np.max(np.abs(samples))) or 1.0
    samples = samples * (0.89 / peak)  # normalisation du niveau
    OUT.mkdir(parents=True, exist_ok=True)
    mp3 = OUT / f"{meta['id']}.mp3"
    with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as f:
        wav = f.name
    sf.write(wav, samples, SR)
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', wav, '-ac', '1', '-ar', str(SR), '-b:a', BITRATE,
                    '-metadata', f"title={meta['titre']}", '-metadata', 'artist=CFC Révision',
                    '-metadata', 'album=CFC Révision — Formation audio', '-metadata', 'genre=Formation',
                    '-metadata', f"track={meta['ordre']}", str(mp3)], check=True)
    os.unlink(wav)
    entry = {k: meta[k] for k in ('id', 'type', 'titre', 'resume') }
    entry['ordre'] = int(meta['ordre'])
    for k in ('dco', 'comp', 'tp'):
        if meta.get(k):
            entry[k] = meta[k]
    entry.update(fichier=f"audio/{mp3.name}", duree=round(len(samples) / SR), taille=mp3.stat().st_size,
                 mots=sum(len(b['text'].split()) for b in blocks if b['kind'] != 'pause'), chapitres=chapters, hash=digest)
    return entry, cues

def check(files):
    """Signale les passages que le phonémiseur lirait en anglais ou qui contiennent des sigles non prévus."""
    from kokoro_onnx.tokenizer import Tokenizer
    tk, n = Tokenizer(), 0
    for f in files:
        meta, blocks, _ = parse(f)
        for b in blocks:
            if b['kind'] == 'pause':
                continue
            s = speak(b['text'])
            for w in set(re.findall(r'\b[A-ZÉÈ]{2,}\b', s)):
                print(f"{meta['id']}: sigle non traité « {w} »"); n += 1
            for w in set(re.findall(r"[\wàâçéèêëîïôûùüœ'-]+", s)):
                if w.lower() not in ALLOW_EN and '(en)' in tk.phonemize(w, LANG):
                    print(f"{meta['id']}: mot lu à l'anglaise « {w} »"); n += 1
            if re.search(r'\d[.:/]\d|[&@#€$]', s):
                print(f"{meta['id']}: nombre ou symbole à écrire en toutes lettres : {s[:80]}"); n += 1
    print(f'{n} point(s) à corriger' if n else 'Prononciation : aucun point signalé')
    return n

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--check', action='store_true')
    ap.add_argument('--watch', action='store_true')
    ap.add_argument('--only')
    ap.add_argument('--shard', default='0/1', help='i/n : répartit les épisodes entre n processus lancés en parallèle')
    a = ap.parse_args()
    shard_i, shard_n = (int(x) for x in a.shard.split('/'))
    if a.check:
        sys.exit(1 if check(sorted(SRC.glob('*.md'))) else 0)
    while True:
        manifest = {e['id']: e for e in load_json(DATA / 'manifest.json', [])}
        transcripts = load_json(DATA / 'transcripts.json', {})
        pending = []
        for f in sorted(SRC.glob('*.md')):
            try:
                meta, blocks, digest = parse(f)
            except SystemExit as e:
                print(e); continue
            if a.only and meta['id'] != a.only:
                continue
            if int(meta['ordre']) % shard_n != shard_i:
                continue
            done = manifest.get(meta['id'], {}).get('hash') == digest and (OUT / f"{meta['id']}.mp3").exists()
            if not done:
                pending.append((meta, blocks, digest))
        if not pending:
            if a.watch and not (SRC / '.stop').exists():
                time.sleep(15); continue
            break
        meta, blocks, digest = pending[0]
        t0 = time.time()
        entry, cues = build(meta, blocks, digest)
        DATA.mkdir(parents=True, exist_ok=True)
        with open(DATA / '.lock', 'w') as lock:  # plusieurs processus peuvent écrire le manifeste
            fcntl.flock(lock, fcntl.LOCK_EX)
            manifest = {e['id']: e for e in load_json(DATA / 'manifest.json', [])}
            transcripts = load_json(DATA / 'transcripts.json', {})
            manifest[entry['id']] = entry
            transcripts[entry['id']] = cues
            save_json(DATA / 'manifest.json', sorted(manifest.values(), key=lambda e: e['ordre']))
            save_json(DATA / 'transcripts.json', dict(sorted(transcripts.items())))
        print(f"{entry['id']}: {entry['duree']} s, {entry['taille'] // 1024} Ko, {entry['mots']} mots, calcul {time.time() - t0:.0f} s — reste {len(pending) - 1}", flush=True)

if __name__ == '__main__':
    main()

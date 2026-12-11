import React, { useEffect, useRef, useState } from 'react';
import {
  Crosshair,
  Flame,
  Maximize2,
  Play,
  RotateCcw,
  Shield,
  Trophy,
  UserPlus,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { playFinish, playHit, playMiss } from './audio';

type GameMode = 'flick' | 'reaction' | 'defense';
type Phase = 'idle' | 'playing' | 'summary';

interface LeaderboardEntry {
  id: string;
  tag: string;
  mode: GameMode;
  score: number;
  accuracy: number;
  avgMs: number;
  rank: string;
  ts: number;
}

interface TargetNode {
  id: number;
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  born: number;
  ttl: number;
  color: string;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color: string;
}

interface FloatingText {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
}

const STORAGE_KEY = 'skyline_reflex_booth_leaderboard_v1';

const SEED_SCORES: LeaderboardEntry[] = [
  { id: 's1', tag: 'C9X', mode: 'flick', score: 4250, accuracy: 94, avgMs: 245, rank: 'CHALLENGER', ts: 1 },
  { id: 's2', tag: 'OXY', mode: 'flick', score: 3820, accuracy: 91, avgMs: 268, rank: 'RADIANT', ts: 2 },
  { id: 's3', tag: 'BLZ', mode: 'defense', score: 3100, accuracy: 88, avgMs: 310, rank: 'PRO', ts: 3 },
  { id: 's4', tag: 'JBR', mode: 'reaction', score: 2650, accuracy: 100, avgMs: 212, rank: 'RADIANT', ts: 4 },
];

function computeRank(score: number): string {
  if (score >= 4000) return 'CHALLENGER';
  if (score >= 2800) return 'RADIANT';
  if (score >= 1600) return 'PRO';
  return 'ACADEMY';
}

export default function App() {
  const [mode, setMode] = useState<GameMode>('flick');
  const [phase, setPhase] = useState<Phase>('idle');
  const [playerTag, setPlayerTag] = useState('PLY');
  const playerTagRef = useRef('PLY');
  playerTagRef.current = playerTag;
  const [muted, setMuted] = useState(false);
  const [kioskMode, setKioskMode] = useState(false);

  // Live HUD state
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(1);
  const [maxCombo, setMaxCombo] = useState(1);
  const [hits, setHits] = useState(0);
  const [shots, setShots] = useState(0);
  const [timeLeft, setTimeLeft] = useState(30);
  const [avgMs, setAvgMs] = useState(0);
  const [coreHp, setCoreHp] = useState(100);
  const [reactionBanner, setReactionBanner] = useState<string>('WAIT FOR CYAN SIGNAL...');

  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) return JSON.parse(saved);
    } catch {}
    return SEED_SCORES;
  });

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<{
    phase: Phase;
    mode: GameMode;
    score: number;
    combo: number;
    maxCombo: number;
    hits: number;
    shots: number;
    reactionTimes: number[];
    targets: TargetNode[];
    particles: Particle[];
    popups: FloatingText[];
    nextId: number;
    endTime: number;
    lastSpawn: number;
    coreHp: number;
    reactReadyAt: number;
    reactRound: number;
    reactWaiting: boolean;
  }>({
    phase: 'idle',
    mode: 'flick',
    score: 0,
    combo: 1,
    maxCombo: 1,
    hits: 0,
    shots: 0,
    reactionTimes: [],
    targets: [],
    particles: [],
    popups: [],
    nextId: 1,
    endTime: 0,
    lastSpawn: 0,
    coreHp: 100,
    reactReadyAt: 0,
    reactRound: 0,
    reactWaiting: false,
  });

  const saveScore = (finalScore: number, finalHits: number, finalShots: number, reacts: number[]) => {
    const acc = finalShots > 0 ? Math.round((finalHits / finalShots) * 100) : 100;
    const avg = reacts.length > 0 ? Math.round(reacts.reduce((a, b) => a + b, 0) / reacts.length) : 0;
    const entry: LeaderboardEntry = {
      id: `${Date.now()}`,
      tag: (playerTagRef.current.trim() || 'PLY').toUpperCase().slice(0, 6),
      mode,
      score: finalScore,
      accuracy: acc,
      avgMs: avg,
      rank: computeRank(finalScore),
      ts: Date.now(),
    };
    setLeaderboard((prev) => {
      const next = [...prev, entry].sort((a, b) => b.score - a.score).slice(0, 10);
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const finishGame = () => {
    const st = stateRef.current;
    if (st.phase !== 'playing') return;
    st.phase = 'summary';
    setPhase('summary');
    const avg =
      st.reactionTimes.length > 0
        ? Math.round(st.reactionTimes.reduce((a, b) => a + b, 0) / st.reactionTimes.length)
        : 0;
    setAvgMs(avg);
    playFinish(muted);
    saveScore(st.score, st.hits, st.shots, st.reactionTimes);
  };

  const startGame = (chosenMode: GameMode = mode) => {
    setMode(chosenMode);
    const now = performance.now();
    const duration = chosenMode === 'defense' ? 35000 : 30000;
    const st = stateRef.current;
    st.phase = 'playing';
    st.mode = chosenMode;
    st.score = 0;
    st.combo = 1;
    st.maxCombo = 1;
    st.hits = 0;
    st.shots = 0;
    st.reactionTimes = [];
    st.targets = [];
    st.particles = [];
    st.popups = [];
    st.endTime = now + duration;
    st.lastSpawn = 0;
    st.coreHp = 100;
    st.reactRound = 0;
    st.reactWaiting = chosenMode === 'reaction';
    st.reactReadyAt = now + 900 + Math.random() * 1600;

    setScore(0);
    setCombo(1);
    setMaxCombo(1);
    setHits(0);
    setShots(0);
    setAvgMs(0);
    setCoreHp(100);
    setTimeLeft(Math.round(duration / 1000));
    setReactionBanner('WAIT FOR CYAN SIGNAL...');
    setPhase('playing');
  };

  const resetForNextPlayer = () => {
    stateRef.current.phase = 'idle';
    setPhase('idle');
    setPlayerTag('');
    setScore(0);
    setCombo(1);
    setHits(0);
    setShots(0);
  };

  // Main 60 FPS Canvas Loop
  useEffect(() => {
    let raf = 0;
    const loop = (now: number) => {
      const canvas = canvasRef.current;
      const st = stateRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const W = canvas.width;
          const H = canvas.height;
          ctx.clearRect(0, 0, W, H);

          // Subtle esports grid
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
          ctx.lineWidth = 1;
          for (let gx = 0; gx < W; gx += 48) {
            ctx.beginPath();
            ctx.moveTo(gx, 0);
            ctx.lineTo(gx, H);
            ctx.stroke();
          }
          for (let gy = 0; gy < H; gy += 48) {
            ctx.beginPath();
            ctx.moveTo(0, gy);
            ctx.lineTo(W, gy);
            ctx.stroke();
          }

          if (st.phase === 'playing') {
            const remMs = Math.max(0, st.endTime - now);
            setTimeLeft(Math.ceil(remMs / 1000));
            if (remMs <= 0 && st.mode !== 'reaction') {
              finishGame();
            }

            // Spawn logic per mode
            if (st.mode === 'flick') {
              if (st.targets.length < 3 && now - st.lastSpawn > 420) {
                st.lastSpawn = now;
                const r = 24 + Math.random() * 12;
                st.targets.push({
                  id: st.nextId++,
                  x: 60 + Math.random() * (W - 120),
                  y: 60 + Math.random() * (H - 120),
                  r,
                  vx: 0,
                  vy: 0,
                  born: now,
                  ttl: 2200,
                  color: '#38bdf8',
                });
              }
              st.targets = st.targets.filter((t) => now - t.born < t.ttl);
            } else if (st.mode === 'defense') {
              // Draw central Cloud9 Core
              const cx = W / 2;
              const cy = H / 2;
              ctx.beginPath();
              ctx.arc(cx, cy, 34, 0, Math.PI * 2);
              ctx.fillStyle = st.coreHp > 40 ? 'rgba(56, 189, 248, 0.22)' : 'rgba(244, 63, 94, 0.28)';
              ctx.fill();
              ctx.lineWidth = 3;
              ctx.strokeStyle = st.coreHp > 40 ? '#38bdf8' : '#f43f5e';
              ctx.stroke();
              ctx.fillStyle = '#e0f2fe';
              ctx.font = 'bold 13px Inter, sans-serif';
              ctx.textAlign = 'center';
              ctx.fillText(`CORE ${st.coreHp}%`, cx, cy + 5);

              if (now - st.lastSpawn > 650) {
                st.lastSpawn = now;
                const angle = Math.random() * Math.PI * 2;
                const dist = Math.max(W, H) * 0.52;
                const sx = cx + Math.cos(angle) * dist;
                const sy = cy + Math.sin(angle) * dist;
                const speed = 1.65 + (st.hits * 0.04);
                st.targets.push({
                  id: st.nextId++,
                  x: sx,
                  y: sy,
                  r: 22,
                  vx: ((cx - sx) / dist) * speed,
                  vy: ((cy - sy) / dist) * speed,
                  born: now,
                  ttl: 10000,
                  color: '#f97316',
                });
              }

              const nextTargets: TargetNode[] = [];
              for (const t of st.targets) {
                t.x += t.vx;
                t.y += t.vy;
                const d = Math.hypot(t.x - cx, t.y - cy);
                if (d < 40) {
                  st.coreHp = Math.max(0, st.coreHp - 20);
                  setCoreHp(st.coreHp);
                  playMiss(muted);
                  if (st.coreHp <= 0) {
                    finishGame();
                  }
                } else {
                  nextTargets.push(t);
                }
              }
              st.targets = nextTargets;
            } else if (st.mode === 'reaction') {
              if (st.reactWaiting && now >= st.reactReadyAt) {
                st.reactWaiting = false;
                setReactionBanner('CLICK NOW!');
                st.targets = [
                  {
                    id: st.nextId++,
                    x: 90 + Math.random() * (W - 180),
                    y: 90 + Math.random() * (H - 180),
                    r: 42,
                    vx: 0,
                    vy: 0,
                    born: now,
                    ttl: 5000,
                    color: '#22d3ee',
                  },
                ];
              }
            }
          }

          // Draw Targets
          for (const t of st.targets) {
            ctx.beginPath();
            ctx.arc(t.x, t.y, t.r, 0, Math.PI * 2);
            ctx.fillStyle = `${t.color}33`;
            ctx.fill();
            ctx.lineWidth = 3;
            ctx.strokeStyle = t.color;
            ctx.stroke();

            // Inner bullseye ring
            ctx.beginPath();
            ctx.arc(t.x, t.y, t.r * 0.42, 0, Math.PI * 2);
            ctx.fillStyle = '#ffffff';
            ctx.fill();
          }

          // Particles
          st.particles = st.particles.filter((p) => p.life > 0);
          for (const p of st.particles) {
            p.x += p.vx;
            p.y += p.vy;
            p.life -= 0.04;
            ctx.globalAlpha = Math.max(0, p.life);
            ctx.fillStyle = p.color;
            ctx.beginPath();
            ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.globalAlpha = 1;

          // Floating Score Popups
          st.popups = st.popups.filter((fp) => fp.life > 0);
          for (const fp of st.popups) {
            fp.y -= 1.1;
            fp.life -= 0.03;
            ctx.globalAlpha = Math.max(0, fp.life);
            ctx.fillStyle = fp.color;
            ctx.font = 'bold 14px Inter, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(fp.text, fp.x, fp.y);
          }
          ctx.globalAlpha = 1;
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [muted]);

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const st = stateRef.current;
    if (st.phase !== 'playing') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const mx = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const my = ((e.clientY - rect.top) / rect.height) * canvas.height;
    const now = performance.now();

    st.shots += 1;
    setShots(st.shots);

    if (st.mode === 'reaction' && st.reactWaiting) {
      playMiss(muted);
      st.score = Math.max(0, st.score - 100);
      setScore(st.score);
      setReactionBanner('TOO EARLY! WAIT FOR CYAN...');
      return;
    }

    let hitIdx = -1;
    let isCrit = false;
    for (let i = st.targets.length - 1; i >= 0; i--) {
      const t = st.targets[i];
      const d = Math.hypot(mx - t.x, my - t.y);
      if (d <= t.r + 4) {
        hitIdx = i;
        isCrit = d <= t.r * 0.45;
        break;
      }
    }

    if (hitIdx >= 0) {
      const target = st.targets[hitIdx];
      st.targets.splice(hitIdx, 1);
      const reactMs = Math.round(now - target.born);
      st.reactionTimes.push(reactMs);
      st.hits += 1;
      st.combo = Math.min(5, st.combo + 1);
      st.maxCombo = Math.max(st.maxCombo, st.combo);

      const pts = (isCrit ? 150 : 100) * st.combo;
      st.score += pts;

      setHits(st.hits);
      setCombo(st.combo);
      setMaxCombo(st.maxCombo);
      setScore(st.score);
      setAvgMs(Math.round(st.reactionTimes.reduce((a, b) => a + b, 0) / st.reactionTimes.length));
      playHit(muted, isCrit, st.combo);

      for (let p = 0; p < 14; p++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 1.5 + Math.random() * 4;
        st.particles.push({
          x: target.x,
          y: target.y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          life: 1,
          color: isCrit ? '#facc15' : '#38bdf8',
        });
      }
      st.popups.push({
        x: target.x,
        y: target.y - 14,
        text: isCrit ? `+${pts} CRIT!` : `+${pts}`,
        color: isCrit ? '#facc15' : '#38bdf8',
        life: 1,
      });

      if (st.mode === 'reaction') {
        st.reactRound += 1;
        if (st.reactRound >= 5) {
          finishGame();
        } else {
          st.reactWaiting = true;
          st.reactReadyAt = now + 700 + Math.random() * 1400;
          setReactionBanner(`${reactMs} ms! NEXT SIGNAL SOON...`);
        }
      }
    } else {
      st.combo = 1;
      setCombo(1);
      playMiss(muted);
      st.popups.push({ x: mx, y: my, text: 'MISS', color: '#f43f5e', life: 0.8 });
    }
  };

  const accuracy = shots > 0 ? Math.round((hits / shots) * 100) : 100;

  return (
    <div className="min-h-screen bg-[#060a14] text-slate-100 flex flex-col">
      {/* Booth Header */}
      <header className="border-b border-slate-800/80 bg-[#0b1120]/90 backdrop-blur px-5 py-3">
        <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-sky-400 to-cyan-600 flex items-center justify-center shadow-lg shadow-sky-500/20">
              <Zap className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-extrabold tracking-tight text-white">Skyline Reflex</h1>
                <span className="px-2 py-0.5 text-[11px] font-semibold rounded-full bg-sky-500/15 text-sky-300 border border-sky-500/30">
                  OFFLINE BOOTH ARCADE
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Zero-Latency 60 FPS Aim, Reaction & Core Defense Challenge • Local Kiosk Leaderboard
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="text"
              maxLength={6}
              placeholder="TAG"
              value={playerTag}
              onChange={(e) => setPlayerTag(e.target.value.toUpperCase())}
              className="w-20 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-bold text-center text-sky-300 uppercase"
            />
            <button
              onClick={resetForNextPlayer}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5 text-sky-400" />
              Next Player
            </button>
            <button
              onClick={() => setMuted(!muted)}
              className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
              title="Toggle Sound"
            >
              {muted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4 text-sky-400" />}
            </button>
            <button
              onClick={() => setKioskMode(!kioskMode)}
              className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
              title="Toggle Kiosk Focus"
            >
              <Maximize2 className="w-4 h-4 text-sky-400" />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-[1440px] w-full mx-auto px-5 py-5 flex-1 grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left/Center Arena */}
        <section className={`${kioskMode ? 'lg:col-span-12' : 'lg:col-span-8'} flex flex-col gap-4`}>
          {/* Mode Selector + Live HUD */}
          <div className="bg-[#0d1424] border border-slate-800 rounded-2xl p-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              {[
                { id: 'flick', label: 'Flick-Shot Precision', icon: Crosshair },
                { id: 'reaction', label: 'Reaction Flash (ms)', icon: Zap },
                { id: 'defense', label: 'Skyward Core Defense', icon: Shield },
              ].map((m) => {
                const Icon = m.icon;
                const active = mode === m.id;
                return (
                  <button
                    key={m.id}
                    onClick={() => startGame(m.id as GameMode)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
                      active
                        ? 'bg-sky-500 text-slate-950'
                        : 'bg-slate-900 text-slate-300 hover:bg-slate-800 border border-slate-800'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {m.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-4 text-xs font-mono">
              <span>SCORE <strong className="text-sky-400 text-sm">{score}</strong></span>
              <span>COMBO <strong className="text-amber-400 text-sm">x{combo}</strong></span>
              <span>ACC <strong className="text-emerald-400 text-sm">{accuracy}%</strong></span>
              {mode === 'reaction' ? (
                <span>AVG <strong className="text-cyan-300 text-sm">{avgMs}ms</strong></span>
              ) : (
                <span>TIME <strong className="text-rose-400 text-sm">{timeLeft}s</strong></span>
              )}
            </div>
          </div>

          {/* Interactive 60 FPS Canvas */}
          <div className="relative bg-[#050811] border border-slate-800 rounded-2xl overflow-hidden aspect-[16/10] shadow-2xl">
            <canvas
              ref={canvasRef}
              width={960}
              height={600}
              onClick={handleCanvasClick}
              className="w-full h-full cursor-crosshair block"
            />

            {phase === 'playing' && mode === 'reaction' && (
              <div className="absolute top-4 left-1/2 -translate-x-1/2 px-4 py-1.5 rounded-full bg-slate-900/90 border border-cyan-500/40 text-xs font-bold text-cyan-300 pointer-events-none">
                {reactionBanner}
              </div>
            )}

            {phase === 'idle' && (
              <div className="absolute inset-0 bg-slate-950/80 backdrop-blur-sm flex flex-col items-center justify-center p-6 text-center space-y-4">
                <div className="px-3 py-1 rounded-full bg-sky-500/15 border border-sky-500/30 text-sky-300 text-xs font-bold">
                  BOOTH READY • NO TUTORIAL NEEDED
                </div>
                <h2 className="text-3xl font-extrabold text-white">Test Your Esports Reflexes</h2>
                <p className="text-sm text-slate-300 max-w-md">
                  Enter your 3-letter player tag above, pick a mode, and beat the booth high score in 30 seconds.
                </p>
                <button
                  onClick={() => startGame(mode)}
                  className="flex items-center gap-2 px-7 py-3.5 rounded-2xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-extrabold text-sm shadow-xl shadow-sky-500/25 cursor-pointer"
                >
                  <Play className="w-4 h-4 fill-current" />
                  START {mode.toUpperCase()} RUN
                </button>
              </div>
            )}

            {phase === 'summary' && (
              <div className="absolute inset-0 bg-slate-950/88 backdrop-blur-sm flex flex-col items-center justify-center p-6 text-center space-y-4">
                <span className="px-3 py-1 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-300 text-xs font-extrabold">
                  RANK ACHIEVED: {computeRank(score)}
                </span>
                <div className="text-5xl font-black text-sky-400">{score.toLocaleString()}</div>
                <div className="grid grid-cols-3 gap-4 text-xs bg-slate-900/90 border border-slate-800 rounded-xl px-6 py-3">
                  <div>
                    <div className="text-slate-400">ACCURACY</div>
                    <div className="text-base font-bold text-emerald-400">{accuracy}%</div>
                  </div>
                  <div>
                    <div className="text-slate-400">MAX COMBO</div>
                    <div className="text-base font-bold text-amber-400">x{maxCombo}</div>
                  </div>
                  <div>
                    <div className="text-slate-400">AVG REACTION</div>
                    <div className="text-base font-bold text-cyan-300">{avgMs ? `${avgMs} ms` : '—'}</div>
                  </div>
                </div>
                <div className="flex gap-3">
                  <button
                    onClick={() => startGame(mode)}
                    className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Play Again
                  </button>
                  <button
                    onClick={resetForNextPlayer}
                    className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" /> Next Player
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Right: Offline Booth Top-10 Leaderboard */}
        {!kioskMode && (
          <aside className="lg:col-span-4 bg-[#0d1424] border border-slate-800 rounded-2xl p-4 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <Trophy className="w-4 h-4 text-amber-400" />
                  Live Booth Leaderboard (Offline)
                </h2>
                <span className="text-[11px] text-slate-400 flex items-center gap-1">
                  <Flame className="w-3 h-3 text-sky-400" /> Top 10
                </span>
              </div>

              <div className="space-y-2">
                {leaderboard.map((row, idx) => (
                  <div
                    key={row.id}
                    className="p-2.5 rounded-xl bg-slate-900/80 border border-slate-800 flex items-center justify-between text-xs"
                  >
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`w-6 h-6 rounded-lg flex items-center justify-center font-bold ${
                          idx === 0
                            ? 'bg-amber-500 text-slate-950'
                            : idx === 1
                            ? 'bg-slate-300 text-slate-950'
                            : idx === 2
                            ? 'bg-orange-600 text-white'
                            : 'bg-slate-800 text-slate-300'
                        }`}
                      >
                        {idx + 1}
                      </span>
                      <div>
                        <div className="font-bold text-white">
                          {row.tag}{' '}
                          <span className="text-[10px] font-normal text-sky-400 uppercase">• {row.mode}</span>
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {row.rank} • {row.accuracy}% acc {row.avgMs ? `• ${row.avgMs}ms` : ''}
                        </div>
                      </div>
                    </div>
                    <span className="font-extrabold text-sky-300 font-mono">{row.score.toLocaleString()}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-4 pt-3 border-t border-slate-800 text-[11px] text-slate-400">
              Scores persist locally via browser storage with zero Wi-Fi required for event booth reliability.
            </div>
          </aside>
        )}
      </main>
    </div>
  );
}

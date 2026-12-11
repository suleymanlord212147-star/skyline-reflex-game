import React, { useEffect, useRef, useState } from 'react';
import {
  Crosshair,
  Flame,
  Maximize2,
  Play,
  RotateCcw,
  Shield,
  Sparkles,
  Trophy,
  UserPlus,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { playFinish, playHit, playMiss, playPowerup, playShockwave } from './audio';

type GameMode = 'flick' | 'reaction' | 'defense';
type Phase = 'idle' | 'playing' | 'summary';
type Difficulty = 'standard' | 'pro' | 'challenger';
type CrosshairStyle = 'cross' | 'dot' | 'ring';
type TargetKind = 'standard' | 'dasher' | 'heavy' | 'overclock' | 'nova';

interface LeaderboardEntry {
  id: string;
  tag: string;
  mode: GameMode;
  difficulty: Difficulty;
  score: number;
  accuracy: number;
  avgMs: number;
  rank: string;
  ts: number;
}

interface TargetNode {
  id: number;
  kind: TargetKind;
  x: number;
  y: number;
  r: number;
  hp: number;
  maxHp: number;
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

interface Ripple {
  x: number;
  y: number;
  r: number;
  maxR: number;
  life: number;
  color: string;
}

interface LaserBeam {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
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

const STORAGE_KEY = 'skyline_reflex_booth_leaderboard_v2';

const SEED_SCORES: LeaderboardEntry[] = [
  { id: 's1', tag: 'C9X', mode: 'flick', difficulty: 'challenger', score: 6450, accuracy: 95, avgMs: 228, rank: 'CHALLENGER', ts: 1 },
  { id: 's2', tag: 'OXY', mode: 'flick', difficulty: 'pro', score: 5120, accuracy: 92, avgMs: 254, rank: 'RADIANT', ts: 2 },
  { id: 's3', tag: 'BLZ', mode: 'defense', difficulty: 'pro', score: 4180, accuracy: 89, avgMs: 295, rank: 'RADIANT', ts: 3 },
  { id: 's4', tag: 'JBR', mode: 'reaction', difficulty: 'standard', score: 3150, accuracy: 100, avgMs: 204, rank: 'PRO', ts: 4 },
];

function computeRank(score: number): string {
  if (score >= 6000) return 'CHALLENGER';
  if (score >= 4000) return 'RADIANT';
  if (score >= 2200) return 'PRO';
  return 'ACADEMY';
}

export default function App() {
  const [mode, setMode] = useState<GameMode>('flick');
  const [difficulty, setDifficulty] = useState<Difficulty>('pro');
  const [crosshair, setCrosshair] = useState<CrosshairStyle>('cross');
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
  const [overclockLeft, setOverclockLeft] = useState(0);
  const [empCharge, setEmpCharge] = useState(100);
  const [reactionBanner, setReactionBanner] = useState<string>('WAIT FOR CYAN SIGNAL...');

  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) return JSON.parse(saved);
    } catch {}
    return SEED_SCORES;
  });

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mouseRef = useRef<{ x: number; y: number }>({ x: 480, y: 300 });
  const starsRef = useRef(
    Array.from({ length: 65 }).map(() => ({
      x: Math.random() * 960,
      y: Math.random() * 600,
      s: 0.6 + Math.random() * 1.8,
      v: 0.18 + Math.random() * 0.45,
    }))
  );

  const stateRef = useRef({
    phase: 'idle' as Phase,
    mode: 'flick' as GameMode,
    difficulty: 'pro' as Difficulty,
    score: 0,
    combo: 1,
    maxCombo: 1,
    hits: 0,
    shots: 0,
    reactionTimes: [] as number[],
    targets: [] as TargetNode[],
    particles: [] as Particle[],
    ripples: [] as Ripple[],
    lasers: [] as LaserBeam[],
    popups: [] as FloatingText[],
    nextId: 1,
    endTime: 0,
    lastSpawn: 0,
    coreHp: 100,
    shake: 0,
    overclockUntil: 0,
    empReadyAt: 0,
    reactReadyAt: 0,
    reactRound: 0,
    reactWaiting: false,
  });

  const saveScore = (finalScore: number, finalHits: number, finalShots: number, reacts: number[]) => {
    const acc = finalShots > 0 ? Math.min(100, Math.round((finalHits / finalShots) * 100)) : 100;
    const avg = reacts.length > 0 ? Math.round(reacts.reduce((a, b) => a + b, 0) / reacts.length) : 0;
    const entry: LeaderboardEntry = {
      id: `${Date.now()}`,
      tag: (playerTagRef.current.trim() || 'PLY').toUpperCase().slice(0, 6),
      mode: stateRef.current.mode,
      difficulty: stateRef.current.difficulty,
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

  const triggerEmpShockwave = () => {
    const st = stateRef.current;
    const now = performance.now();
    if (st.phase !== 'playing' || now < st.empReadyAt) return;
    st.empReadyAt = now + 8000;
    setEmpCharge(0);
    st.shake = 10;
    playShockwave(muted);
    st.ripples.push({ x: 480, y: 300, r: 20, maxR: 520, life: 1, color: '#38bdf8' });

    // Clear all non-heavy or damage all targets on screen
    let cleared = 0;
    const survivors: TargetNode[] = [];
    for (const t of st.targets) {
      if (t.kind === 'heavy' && t.hp > 1) {
        t.hp -= 1;
        survivors.push(t);
      } else {
        cleared += 1;
        st.hits += 1;
        st.score += 120 * st.combo;
        st.popups.push({ x: t.x, y: t.y, text: `EMP +${120 * st.combo}`, color: '#38bdf8', life: 1 });
        for (let p = 0; p < 10; p++) {
          const ang = Math.random() * Math.PI * 2;
          st.particles.push({
            x: t.x,
            y: t.y,
            vx: Math.cos(ang) * 4,
            vy: Math.sin(ang) * 4,
            life: 1,
            color: '#38bdf8',
          });
        }
      }
    }
    st.targets = survivors;
    if (cleared > 0) {
      setHits(st.hits);
      setScore(st.score);
    }
  };

  const startGame = (chosenMode: GameMode = mode) => {
    setMode(chosenMode);
    const now = performance.now();
    const duration = chosenMode === 'defense' ? 35000 : 30000;
    const st = stateRef.current;
    st.phase = 'playing';
    st.mode = chosenMode;
    st.difficulty = difficulty;
    st.score = 0;
    st.combo = 1;
    st.maxCombo = 1;
    st.hits = 0;
    st.shots = 0;
    st.reactionTimes = [];
    st.targets = [];
    st.particles = [];
    st.ripples = [];
    st.lasers = [];
    st.popups = [];
    st.endTime = now + duration;
    st.lastSpawn = 0;
    st.coreHp = 100;
    st.shake = 0;
    st.overclockUntil = 0;
    st.empReadyAt = now;
    st.reactRound = 0;
    st.reactWaiting = chosenMode === 'reaction';
    st.reactReadyAt = now + 900 + Math.random() * 1400;

    setScore(0);
    setCombo(1);
    setMaxCombo(1);
    setHits(0);
    setShots(0);
    setAvgMs(0);
    setOverclockLeft(0);
    setEmpCharge(100);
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

  // Keyboard SPACE for EMP Shockwave
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Space' && stateRef.current.phase === 'playing') {
        e.preventDefault();
        triggerEmpShockwave();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [muted]);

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
          ctx.save();

          // Micro Screen Shake
          if (st.shake > 0.2) {
            ctx.translate((Math.random() - 0.5) * st.shake, (Math.random() - 0.5) * st.shake);
            st.shake *= 0.85;
          }

          ctx.clearRect(0, 0, W, H);

          // Cyber-Starfield Backdrop
          for (const star of starsRef.current) {
            star.y += star.v;
            if (star.y > H) {
              star.y = 0;
              star.x = Math.random() * W;
            }
            ctx.fillStyle = st.combo >= 4 ? 'rgba(250, 204, 21, 0.35)' : 'rgba(56, 189, 248, 0.35)';
            ctx.fillRect(star.x, star.y, star.s, star.s);
          }

          // Subtle hex/grid
          ctx.strokeStyle = st.overclockUntil > now ? 'rgba(250, 204, 21, 0.11)' : 'rgba(56, 189, 248, 0.08)';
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

          // Attract Mode ambient orbital rings when idle
          if (st.phase === 'idle') {
            for (let i = 0; i < 3; i++) {
              const ang = now * 0.0008 + i * 2.1;
              const ax = W / 2 + Math.cos(ang) * (150 + i * 55);
              const ay = H / 2 + Math.sin(ang * 1.3) * (90 + i * 35);
              ctx.beginPath();
              ctx.arc(ax, ay, 18, 0, Math.PI * 2);
              ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
              ctx.lineWidth = 2;
              ctx.stroke();
            }
          }

          if (st.phase === 'playing') {
            const remMs = Math.max(0, st.endTime - now);
            setTimeLeft(Math.ceil(remMs / 1000));
            setOverclockLeft(Math.max(0, Math.ceil((st.overclockUntil - now) / 1000)));
            setEmpCharge(Math.min(100, Math.round(100 - Math.max(0, st.empReadyAt - now) / 80)));

            if (remMs <= 0 && st.mode !== 'reaction') {
              finishGame();
            }

            const speedMult = st.difficulty === 'challenger' ? 1.35 : st.difficulty === 'pro' ? 1.1 : 0.9;
            const slowFactor = st.overclockUntil > now ? 0.55 : 1.0;

            if (st.mode === 'flick') {
              const spawnInterval = Math.round(420 / speedMult);
              if (st.targets.length < 4 && now - st.lastSpawn > spawnInterval) {
                st.lastSpawn = now;
                const roll = Math.random();
                let kind: TargetKind = 'standard';
                let r = 26;
                let hp = 1;
                let color = '#38bdf8';
                let ttl = Math.round(2300 / speedMult);
                let vx = 0;
                let vy = 0;

                if (roll < 0.09) {
                  kind = 'overclock';
                  r = 22;
                  color = '#facc15';
                  ttl = 2600;
                } else if (roll < 0.14) {
                  kind = 'nova';
                  r = 22;
                  color = '#a855f7';
                  ttl = 2500;
                } else if (roll < 0.32) {
                  kind = 'dasher';
                  r = 20;
                  color = '#fbbf24';
                  vx = (Math.random() - 0.5) * 3.4 * speedMult;
                  vy = (Math.random() - 0.5) * 2.6 * speedMult;
                  ttl = 1950;
                } else if (roll < 0.45) {
                  kind = 'heavy';
                  r = 31;
                  hp = 2;
                  color = '#f43f5e';
                  ttl = 2900;
                }

                st.targets.push({
                  id: st.nextId++,
                  kind,
                  x: 70 + Math.random() * (W - 140),
                  y: 70 + Math.random() * (H - 140),
                  r,
                  hp,
                  maxHp: hp,
                  vx,
                  vy,
                  born: now,
                  ttl,
                  color,
                });
              }
              for (const t of st.targets) {
                t.x += t.vx * slowFactor;
                t.y += t.vy * slowFactor;
                if (t.x < 50 || t.x > W - 50) t.vx *= -1;
                if (t.y < 50 || t.y > H - 50) t.vy *= -1;
              }
              st.targets = st.targets.filter((t) => now - t.born < t.ttl);
            } else if (st.mode === 'defense') {
              const cx = W / 2;
              const cy = H / 2;
              // Pulsing Core Shield
              ctx.beginPath();
              ctx.arc(cx, cy, 38 + Math.sin(now * 0.008) * 3, 0, Math.PI * 2);
              ctx.fillStyle = st.coreHp > 40 ? 'rgba(56, 189, 248, 0.22)' : 'rgba(244, 63, 94, 0.28)';
              ctx.fill();
              ctx.lineWidth = 3;
              ctx.strokeStyle = st.coreHp > 40 ? '#38bdf8' : '#f43f5e';
              ctx.stroke();
              ctx.fillStyle = '#e0f2fe';
              ctx.font = 'bold 13px Inter, sans-serif';
              ctx.textAlign = 'center';
              ctx.fillText(`CORE ${st.coreHp}%`, cx, cy + 5);

              if (now - st.lastSpawn > Math.round(620 / speedMult)) {
                st.lastSpawn = now;
                const angle = Math.random() * Math.PI * 2;
                const dist = Math.max(W, H) * 0.54;
                const sx = cx + Math.cos(angle) * dist;
                const sy = cy + Math.sin(angle) * dist;
                const isHeavy = Math.random() < 0.22;
                const spd = (1.6 + st.hits * 0.04) * speedMult;
                st.targets.push({
                  id: st.nextId++,
                  kind: isHeavy ? 'heavy' : 'standard',
                  x: sx,
                  y: sy,
                  r: isHeavy ? 27 : 21,
                  hp: isHeavy ? 2 : 1,
                  maxHp: isHeavy ? 2 : 1,
                  vx: ((cx - sx) / dist) * spd,
                  vy: ((cy - sy) / dist) * spd,
                  born: now,
                  ttl: 12000,
                  color: isHeavy ? '#f43f5e' : '#f97316',
                });
              }

              const nextTargets: TargetNode[] = [];
              for (const t of st.targets) {
                t.x += t.vx * slowFactor;
                t.y += t.vy * slowFactor;
                if (Math.hypot(t.x - cx, t.y - cy) < 42) {
                  st.coreHp = Math.max(0, st.coreHp - 20);
                  st.shake = 12;
                  playMiss(muted);
                  if (st.coreHp <= 0) finishGame();
                } else {
                  nextTargets.push(t);
                }
              }
              st.targets = nextTargets;
            } else if (st.mode === 'reaction') {
              if (st.reactWaiting && now >= st.reactReadyAt) {
                st.reactWaiting = false;
                setReactionBanner('STRIKE NOW!');
                st.targets = [
                  {
                    id: st.nextId++,
                    kind: 'dasher',
                    x: 90 + Math.random() * (W - 180),
                    y: 90 + Math.random() * (H - 180),
                    r: 42,
                    hp: 1,
                    maxHp: 1,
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

          // Draw Laser Tracer Beams
          st.lasers = st.lasers.filter((l) => l.life > 0);
          for (const l of st.lasers) {
            ctx.globalAlpha = l.life;
            ctx.strokeStyle = l.color;
            ctx.lineWidth = 3 * l.life;
            ctx.beginPath();
            ctx.moveTo(l.x1, l.y1);
            ctx.lineTo(l.x2, l.y2);
            ctx.stroke();
          }
          ctx.globalAlpha = 1;

          // Draw Shockwave Ripples
          st.ripples = st.ripples.filter((rp) => rp.life > 0);
          for (const rp of st.ripples) {
            rp.r += (rp.maxR - rp.r) * 0.16;
            rp.life -= 0.045;
            ctx.globalAlpha = Math.max(0, rp.life);
            ctx.strokeStyle = rp.color;
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
            ctx.stroke();
          }
          ctx.globalAlpha = 1;

          // Draw Stylized Targets & Drones
          for (const t of st.targets) {
            const pulse = 1 + Math.sin(now * 0.012 + t.id) * 0.06;
            const rad = t.r * pulse;

            // Outer aura
            ctx.beginPath();
            ctx.arc(t.x, t.y, rad, 0, Math.PI * 2);
            ctx.fillStyle = `${t.color}30`;
            ctx.fill();
            ctx.lineWidth = t.kind === 'heavy' ? 4 : 2.5;
            ctx.strokeStyle = t.color;
            ctx.stroke();

            if (t.kind === 'heavy') {
              // Armor diamond overlay
              ctx.beginPath();
              ctx.moveTo(t.x, t.y - rad * 0.72);
              ctx.lineTo(t.x + rad * 0.72, t.y);
              ctx.lineTo(t.x, t.y + rad * 0.72);
              ctx.lineTo(t.x - rad * 0.72, t.y);
              ctx.closePath();
              ctx.strokeStyle = t.hp > 1 ? '#ffffff' : '#fb7185';
              ctx.lineWidth = 2;
              ctx.stroke();
            } else if (t.kind === 'overclock' || t.kind === 'nova') {
              ctx.fillStyle = '#ffffff';
              ctx.font = 'bold 10px Inter, sans-serif';
              ctx.textAlign = 'center';
              ctx.fillText(t.kind === 'overclock' ? '2X' : 'NOVA', t.x, t.y + 4);
            } else {
              // Bullseye center
              ctx.beginPath();
              ctx.arc(t.x, t.y, rad * 0.4, 0, Math.PI * 2);
              ctx.fillStyle = '#ffffff';
              ctx.fill();
            }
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
            ctx.arc(p.x, p.y, 3.2, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.globalAlpha = 1;

          // Popups
          st.popups = st.popups.filter((fp) => fp.life > 0);
          for (const fp of st.popups) {
            fp.y -= 1.25;
            fp.life -= 0.03;
            ctx.globalAlpha = Math.max(0, fp.life);
            ctx.fillStyle = fp.color;
            ctx.font = 'bold 14px Inter, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(fp.text, fp.x, fp.y);
          }
          ctx.globalAlpha = 1;

          // Custom Esports Crosshair
          if (st.phase === 'playing') {
            const { x: mx, y: my } = mouseRef.current;
            ctx.strokeStyle = st.overclockUntil > now ? '#facc15' : '#38bdf8';
            ctx.lineWidth = 2;
            if (crosshair === 'dot') {
              ctx.beginPath();
              ctx.arc(mx, my, 4, 0, Math.PI * 2);
              ctx.fillStyle = '#38bdf8';
              ctx.fill();
            } else if (crosshair === 'ring') {
              ctx.beginPath();
              ctx.arc(mx, my, 12, 0, Math.PI * 2);
              ctx.stroke();
              ctx.fillRect(mx - 1.5, my - 1.5, 3, 3);
            } else {
              ctx.beginPath();
              ctx.moveTo(mx - 10, my);
              ctx.lineTo(mx - 4, my);
              ctx.moveTo(mx + 4, my);
              ctx.lineTo(mx + 10, my);
              ctx.moveTo(mx, my - 10);
              ctx.lineTo(mx, my - 4);
              ctx.moveTo(mx, my + 4);
              ctx.lineTo(mx, my + 10);
              ctx.stroke();
            }
          }

          ctx.restore();
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [muted, crosshair]);

  const handleCanvasMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    mouseRef.current = {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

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
      if (d <= t.r + 5) {
        hitIdx = i;
        isCrit = d <= t.r * 0.45;
        break;
      }
    }

    if (hitIdx >= 0) {
      const target = st.targets[hitIdx];
      st.lasers.push({
        x1: 480,
        y1: st.mode === 'defense' ? 300 : 590,
        x2: target.x,
        y2: target.y,
        life: 1,
        color: isCrit ? '#facc15' : target.color,
      });

      target.hp -= isCrit && target.kind === 'heavy' ? 2 : 1;
      if (target.hp > 0) {
        playHit(muted, false, st.combo);
        st.popups.push({ x: target.x, y: target.y - 12, text: 'ARMOR CRACK!', color: '#fb7185', life: 0.9 });
        return;
      }

      st.targets.splice(hitIdx, 1);
      const reactMs = Math.round(now - target.born);
      st.reactionTimes.push(reactMs);
      st.hits += 1;
      st.combo = Math.min(5, st.combo + 1);
      st.maxCombo = Math.max(st.maxCombo, st.combo);

      const ocMult = st.overclockUntil > now ? 2 : 1;
      const basePts = target.kind === 'dasher' ? 250 : target.kind === 'heavy' ? 200 : isCrit ? 150 : 100;
      const pts = basePts * st.combo * ocMult;
      st.score += pts;

      if (target.kind === 'overclock') {
        st.overclockUntil = now + 5000;
        playPowerup(muted);
        st.popups.push({ x: target.x, y: target.y - 16, text: 'OVERCLOCK 2X!', color: '#facc15', life: 1.2 });
      } else if (target.kind === 'nova') {
        playShockwave(muted);
        st.shake = 9;
        st.ripples.push({ x: target.x, y: target.y, r: 20, maxR: 460, life: 1, color: '#a855f7' });
        st.hits += st.targets.length;
        st.score += st.targets.length * 150 * st.combo;
        st.targets = [];
        st.popups.push({ x: target.x, y: target.y - 16, text: 'NOVA CLEAR!', color: '#c084fc', life: 1.2 });
      } else {
        playHit(muted, isCrit, st.combo);
        if (isCrit) st.shake = Math.max(st.shake, 4);
        st.popups.push({
          x: target.x,
          y: target.y - 14,
          text: isCrit ? `+${pts} CRIT!` : `+${pts}`,
          color: isCrit ? '#facc15' : '#38bdf8',
          life: 1,
        });
      }

      st.ripples.push({ x: target.x, y: target.y, r: target.r, maxR: target.r * 2.5, life: 0.8, color: target.color });
      for (let p = 0; p < 16; p++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 1.6 + Math.random() * 4.5;
        st.particles.push({
          x: target.x,
          y: target.y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          life: 1,
          color: isCrit ? '#facc15' : target.color,
        });
      }

      setHits(st.hits);
      setCombo(st.combo);
      setMaxCombo(st.maxCombo);
      setScore(st.score);
      setAvgMs(Math.round(st.reactionTimes.reduce((a, b) => a + b, 0) / st.reactionTimes.length));

      if (st.mode === 'reaction') {
        st.reactRound += 1;
        if (st.reactRound >= 5) {
          finishGame();
        } else {
          st.reactWaiting = true;
          st.reactReadyAt = now + 650 + Math.random() * 1400;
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

  const accuracy = shots > 0 ? Math.min(100, Math.round((hits / shots) * 100)) : 100;
  const speedScore = avgMs > 0 ? Math.max(20, Math.min(100, Math.round(125 - avgMs / 4.5))) : 75;
  const comboScore = Math.min(100, maxCombo * 20);

  return (
    <div className="min-h-screen bg-[#060a14] text-slate-100 flex flex-col">
      {/* Header */}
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
                  OVERDRIVE BOOTH EDITION
                </span>
                {overclockLeft > 0 && (
                  <span className="px-2 py-0.5 text-[11px] font-bold rounded-full bg-amber-500/20 text-amber-300 border border-amber-400/40 animate-pulse">
                    OVERCLOCK 2X ({overclockLeft}s)
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400">
                Armored Drones • Power-Ups • SPACE EMP Shockwave • Offline Booth Leaderboard
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value as Difficulty)}
              className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-200"
            >
              <option value="standard">Standard</option>
              <option value="pro">Pro Speed</option>
              <option value="challenger">Challenger</option>
            </select>
            <select
              value={crosshair}
              onChange={(e) => setCrosshair(e.target.value as CrosshairStyle)}
              className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-200"
            >
              <option value="cross">Crosshair: Cross</option>
              <option value="dot">Crosshair: Dot</option>
              <option value="ring">Crosshair: Ring</option>
            </select>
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
            >
              {muted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4 text-sky-400" />}
            </button>
            <button
              onClick={() => setKioskMode(!kioskMode)}
              className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
            >
              <Maximize2 className="w-4 h-4 text-sky-400" />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-[1440px] w-full mx-auto px-5 py-5 flex-1 grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Arena */}
        <section className={`${kioskMode ? 'lg:col-span-12' : 'lg:col-span-8'} flex flex-col gap-4`}>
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
                      active ? 'bg-sky-500 text-slate-950' : 'bg-slate-900 text-slate-300 hover:bg-slate-800 border border-slate-800'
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
              <span>COMBO <strong className={combo >= 4 ? 'text-amber-300 text-sm' : 'text-amber-400 text-sm'}>x{combo}</strong></span>
              <span>ACC <strong className="text-emerald-400 text-sm">{accuracy}%</strong></span>
              <button
                onClick={triggerEmpShockwave}
                disabled={empCharge < 100 || phase !== 'playing'}
                className={`px-2 py-1 rounded-lg text-[11px] font-bold border ${
                  empCharge >= 100 && phase === 'playing'
                    ? 'bg-cyan-500/20 border-cyan-400 text-cyan-300 cursor-pointer'
                    : 'bg-slate-900 border-slate-800 text-slate-500'
                }`}
              >
                EMP [SPACE] {empCharge}%
              </button>
              {mode === 'reaction' ? (
                <span>AVG <strong className="text-cyan-300 text-sm">{avgMs}ms</strong></span>
              ) : (
                <span>TIME <strong className="text-rose-400 text-sm">{timeLeft}s</strong></span>
              )}
            </div>
          </div>

          <div
            className={`relative bg-[#050811] rounded-2xl overflow-hidden aspect-[16/10] shadow-2xl border-2 transition ${
              overclockLeft > 0
                ? 'border-amber-400 shadow-amber-500/20'
                : combo >= 4
                ? 'border-purple-500/70'
                : 'border-slate-800'
            }`}
          >
            <canvas
              ref={canvasRef}
              width={960}
              height={600}
              onMouseMove={handleCanvasMove}
              onClick={handleCanvasClick}
              onContextMenu={(e) => {
                e.preventDefault();
                triggerEmpShockwave();
              }}
              className={`w-full h-full block ${phase === 'playing' ? 'cursor-none' : 'cursor-crosshair'}`}
            />

            {phase === 'playing' && mode === 'reaction' && (
              <div className="absolute top-4 left-1/2 -translate-x-1/2 px-4 py-1.5 rounded-full bg-slate-900/90 border border-cyan-500/40 text-xs font-bold text-cyan-300 pointer-events-none">
                {reactionBanner}
              </div>
            )}

            {phase === 'idle' && (
              <div className="absolute inset-0 bg-slate-950/75 backdrop-blur-xs flex flex-col items-center justify-center p-6 text-center space-y-4">
                <div className="px-3 py-1 rounded-full bg-sky-500/15 border border-sky-500/30 text-sky-300 text-xs font-bold flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" />
                  BOOTH READY • CLICK TARGETS • [SPACE] EMP SHOCKWAVE
                </div>
                <h2 className="text-3xl font-extrabold text-white">Skyline Reflex: Overdrive</h2>
                <p className="text-xs text-slate-300 max-w-lg">
                  Hit cyan drones, crack armored diamonds, snag <strong>2X OVERCLOCK</strong> & <strong>NOVA</strong> orbs, and press <strong>SPACE</strong> to unleash an EMP shockwave.
                </p>
                <button
                  onClick={() => startGame(mode)}
                  className="flex items-center gap-2 px-7 py-3.5 rounded-2xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-extrabold text-sm shadow-xl shadow-sky-500/25 cursor-pointer"
                >
                  <Play className="w-4 h-4 fill-current" />
                  START {mode.toUpperCase()} ({difficulty.toUpperCase()})
                </button>
              </div>
            )}

            {phase === 'summary' && (
              <div className="absolute inset-0 bg-slate-950/90 backdrop-blur-sm flex flex-col items-center justify-center p-6 text-center space-y-4">
                <span className="px-3 py-1 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-300 text-xs font-extrabold">
                  RANK ACHIEVED: {computeRank(score)}
                </span>
                <div className="text-5xl font-black text-sky-400">{score.toLocaleString()}</div>

                {/* 4-Axis Performance Breakdown */}
                <div className="w-full max-w-md bg-slate-900/90 border border-slate-800 rounded-xl p-4 space-y-2 text-left text-xs">
                  {[
                    { label: 'Precision', val: accuracy, col: '#22c55e' },
                    { label: 'Reflex Speed', val: speedScore, col: '#38bdf8' },
                    { label: 'Combo Mastery', val: comboScore, col: '#facc15' },
                    { label: 'Consistency', val: Math.round((accuracy + speedScore) / 2), col: '#a855f7' },
                  ].map((b) => (
                    <div key={b.label}>
                      <div className="flex justify-between mb-0.5">
                        <span className="text-slate-300">{b.label}</span>
                        <span className="font-bold text-white">{b.val}/100</span>
                      </div>
                      <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
                        <div className="h-full rounded-full" style={{ width: `${b.val}%`, backgroundColor: b.col }} />
                      </div>
                    </div>
                  ))}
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

        {/* Leaderboard */}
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
                          <span className="text-[10px] font-normal text-sky-400 uppercase">
                            • {row.mode} ({row.difficulty})
                          </span>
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
              Offline booth persistence enabled — zero Wi-Fi required for live event queues.
            </div>
          </aside>
        )}
      </main>
    </div>
  );
}

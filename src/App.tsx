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

type GameMode = 'arena' | 'flick' | 'reaction' | 'defense';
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

interface Bullet {
  x: number;
  y: number;
  vx: number;
  vy: number;
  fromPlayer: boolean;
  color: string;
}

interface PickupOrb {
  x: number;
  y: number;
  vy: number;
  kind: 'spread' | 'shield' | 'overclock';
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
  const [mode, setMode] = useState<GameMode>('arena');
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
  const hudCacheRef = useRef<{ t: number; oc: number; emp: number }>({ t: -1, oc: -1, emp: -1 });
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
    shipX: 480,
    shipY: 500,
    shipHp: 3,
    spreadUntil: 0,
    lastShotAt: 0,
    bullets: [] as Bullet[],
    pickups: [] as PickupOrb[],
    boss: null as null | { x: number; y: number; vx: number; hp: number; maxHp: number; lastFire: number },
    bossSpawned: false,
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
    st.bullets = st.bullets.filter((b) => b.fromPlayer);
    if (st.boss) {
      st.boss.hp = Math.max(0, st.boss.hp - 8);
      st.popups.push({ x: st.boss.x, y: st.boss.y, text: 'EMP -8 HP!', color: '#38bdf8', life: 1 });
    }
    if (cleared > 0) {
      setHits(st.hits);
      setScore(st.score);
    }
  };

  const startGame = (chosenMode: GameMode = mode) => {
    setMode(chosenMode);
    const now = performance.now();
    const duration = chosenMode === 'arena' ? 45000 : chosenMode === 'defense' ? 35000 : 30000;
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
    st.bullets = [];
    st.pickups = [];
    st.boss = null;
    st.bossSpawned = false;
    st.shipX = 480;
    st.shipY = 500;
    st.shipHp = 3;
    st.spreadUntil = 0;
    st.lastShotAt = 0;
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
    const st = stateRef.current;
    st.phase = 'idle';
    st.targets = [];
    st.lasers = [];
    st.ripples = [];
    st.particles = [];
    st.popups = [];
    st.bullets = [];
    st.pickups = [];
    st.boss = null;
    setPhase('idle');
    setPlayerTag('');
    setScore(0);
    setCombo(1);
    setHits(0);
    setShots(0);
    setEmpCharge(100);
    setOverclockLeft(0);
    setTimeLeft(mode === 'arena' ? 45 : mode === 'defense' ? 35 : 30);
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
            const nextT = Math.ceil(remMs / 1000);
            const nextOc = Math.max(0, Math.ceil((st.overclockUntil - now) / 1000));
            const nextEmp = Math.min(100, Math.round(100 - Math.max(0, st.empReadyAt - now) / 80));
            if (hudCacheRef.current.t !== nextT) {
              hudCacheRef.current.t = nextT;
              setTimeLeft(nextT);
            }
            if (hudCacheRef.current.oc !== nextOc) {
              hudCacheRef.current.oc = nextOc;
              setOverclockLeft(nextOc);
            }
            if (Math.abs(hudCacheRef.current.emp - nextEmp) >= 4 || nextEmp === 100 || nextEmp === 0) {
              if (hudCacheRef.current.emp !== nextEmp) {
                hudCacheRef.current.emp = nextEmp;
                setEmpCharge(nextEmp);
              }
            }

            if (remMs <= 0 && st.mode !== 'reaction') {
              finishGame();
            }

            const speedMult = st.difficulty === 'challenger' ? 1.35 : st.difficulty === 'pro' ? 1.1 : 0.9;
            const slowFactor = st.overclockUntil > now ? 0.55 : 1.0;

            if (st.mode === 'arena') {
              // Snappy Cyber-Interceptor steering toward mouse
              st.shipX += (mouseRef.current.x - st.shipX) * 0.72;
              st.shipY += (Math.max(140, mouseRef.current.y) - st.shipY) * 0.72;

              // Auto-fire plasma bolts
              const fireCd = st.overclockUntil > now ? 115 : 165;
              if (now - st.lastShotAt > fireCd) {
                st.lastShotAt = now;
                const spread = st.spreadUntil > now;
                st.bullets.push({ x: st.shipX - 10, y: st.shipY - 18, vx: 0, vy: -10, fromPlayer: true, color: '#38bdf8' });
                st.bullets.push({ x: st.shipX + 10, y: st.shipY - 18, vx: 0, vy: -10, fromPlayer: true, color: '#38bdf8' });
                if (spread) {
                  st.bullets.push({ x: st.shipX, y: st.shipY - 22, vx: -2.6, vy: -9.6, fromPlayer: true, color: '#facc15' });
                  st.bullets.push({ x: st.shipX, y: st.shipY - 22, vx: 2.6, vy: -9.6, fromPlayer: true, color: '#facc15' });
                }
              }

              // Spawn squadrons
              if (now - st.lastSpawn > Math.round(700 / speedMult)) {
                st.lastSpawn = now;
                const isHeavy = Math.random() < 0.25;
                st.targets.push({
                  id: st.nextId++,
                  kind: isHeavy ? 'heavy' : 'standard',
                  x: 70 + Math.random() * (W - 140),
                  y: -25,
                  r: isHeavy ? 25 : 19,
                  hp: isHeavy ? 2 : 1,
                  maxHp: isHeavy ? 2 : 1,
                  vx: (Math.random() - 0.5) * 2.4 * speedMult,
                  vy: (1.5 + Math.random() * 1.4) * speedMult,
                  born: now,
                  ttl: 15000,
                  color: isHeavy ? '#f43f5e' : '#f97316',
                });
              }

              // Spawn CORE TITAN Boss when <= 31s remaining (14s in)
              if (!st.bossSpawned && remMs <= 31000) {
                st.bossSpawned = true;
                st.boss = { x: W / 2, y: 90, vx: 2.4 * speedMult, hp: 38, maxHp: 38, lastFire: now };
                st.popups.push({ x: W / 2, y: 140, text: 'WARNING: CORE TITAN!', color: '#f43f5e', life: 1.5 });
              }

              // Update Boss
              if (st.boss) {
                const b = st.boss;
                b.x += b.vx;
                if (b.x < 100 || b.x > W - 100) b.vx *= -1;
                if (now - b.lastFire > 1250) {
                  b.lastFire = now;
                  for (const ang of [-0.4, 0, 0.4]) {
                    st.bullets.push({
                      x: b.x,
                      y: b.y + 34,
                      vx: Math.sin(ang) * 4.2,
                      vy: Math.cos(ang) * 4.2,
                      fromPlayer: false,
                      color: '#fb7185',
                    });
                  }
                }
                // Draw Boss + HP bar
                ctx.beginPath();
                ctx.moveTo(b.x, b.y - 36);
                ctx.lineTo(b.x + 56, b.y);
                ctx.lineTo(b.x + 32, b.y + 34);
                ctx.lineTo(b.x - 32, b.y + 34);
                ctx.lineTo(b.x - 56, b.y);
                ctx.closePath();
                ctx.fillStyle = 'rgba(244, 63, 94, 0.25)';
                ctx.fill();
                ctx.lineWidth = 3;
                ctx.strokeStyle = '#f43f5e';
                ctx.stroke();

                // Boss HP bar
                ctx.fillStyle = '#0f172a';
                ctx.fillRect(W / 2 - 140, 14, 280, 12);
                ctx.fillStyle = '#f43f5e';
                ctx.fillRect(W / 2 - 140, 14, 280 * (b.hp / b.maxHp), 12);
                ctx.fillStyle = '#ffffff';
                ctx.font = 'bold 10px Inter, sans-serif';
                ctx.textAlign = 'center';
                ctx.fillText(`CORE TITAN (${b.hp}/${b.maxHp})`, W / 2, 24);
              }

              // Update enemies
              const aliveEnemies: TargetNode[] = [];
              for (const t of st.targets) {
                t.x += t.vx;
                t.y += t.vy;
                if (t.x < 30 || t.x > W - 30) t.vx *= -1;
                if (Math.hypot(t.x - st.shipX, t.y - st.shipY) < t.r + 16) {
                  st.shipHp -= 1;
                  st.shake = 12;
                  playMiss(muted);
                  st.popups.push({ x: st.shipX, y: st.shipY - 22, text: 'SHIELD HIT!', color: '#f43f5e', life: 1 });
                  if (st.shipHp <= 0) finishGame();
                  continue;
                }
                if (t.y < H + 30) aliveEnemies.push(t);
              }
              st.targets = aliveEnemies;

              // Update bullets & collisions
              const nextBullets: Bullet[] = [];
              for (const b of st.bullets) {
                b.x += b.vx;
                b.y += b.vy;
                if (b.y < -20 || b.y > H + 20) continue;
                let consumed = false;
                if (b.fromPlayer) {
                  for (let i = st.targets.length - 1; i >= 0; i--) {
                    const t = st.targets[i];
                    if (Math.hypot(b.x - t.x, b.y - t.y) < t.r + 6) {
                      consumed = true;
                      t.hp -= 1;
                      if (t.hp <= 0) {
                        st.targets.splice(i, 1);
                        st.hits += 1;
                        st.shots += 1;
                        st.combo = Math.min(5, st.combo + 1);
                        st.maxCombo = Math.max(st.maxCombo, st.combo);
                        const pts = (t.kind === 'heavy' ? 220 : 120) * st.combo * (st.overclockUntil > now ? 2 : 1);
                        st.score += pts;
                        setHits(st.hits);
                        setShots(st.shots);
                        setCombo(st.combo);
                        setMaxCombo(st.maxCombo);
                        setScore(st.score);
                        playHit(muted, t.kind === 'heavy', st.combo);
                        st.popups.push({ x: t.x, y: t.y, text: `+${pts}`, color: '#38bdf8', life: 0.9 });
                        if (Math.random() < 0.22) {
                          const kinds: PickupOrb['kind'][] = ['spread', 'overclock', 'shield'];
                          st.pickups.push({ x: t.x, y: t.y, vy: 2.0, kind: kinds[Math.floor(Math.random() * kinds.length)] });
                        }
                      }
                      break;
                    }
                  }
                  if (!consumed && st.boss && Math.hypot(b.x - st.boss.x, b.y - st.boss.y) < 46) {
                    consumed = true;
                    st.boss.hp -= 1;
                    st.score += 45 * st.combo;
                    setScore(st.score);
                    if (st.boss.hp <= 0) {
                      const bx = st.boss.x;
                      const by = st.boss.y;
                      st.boss = null;
                      st.score += 2500;
                      st.shake = 14;
                      setScore(st.score);
                      playShockwave(muted);
                      st.ripples.push({ x: bx, y: by, r: 20, maxR: 380, life: 1, color: '#facc15' });
                      st.popups.push({ x: bx, y: by, text: 'BOSS CLEAR +2500!', color: '#facc15', life: 1.4 });
                    }
                  }
                } else if (Math.hypot(b.x - st.shipX, b.y - st.shipY) < 16) {
                  consumed = true;
                  st.shipHp -= 1;
                  st.shake = 12;
                  playMiss(muted);
                  if (st.shipHp <= 0) finishGame();
                }
                if (!consumed) {
                  nextBullets.push(b);
                  ctx.fillStyle = b.color;
                  ctx.beginPath();
                  ctx.arc(b.x, b.y, b.fromPlayer ? 3.5 : 5.5, 0, Math.PI * 2);
                  ctx.fill();
                }
              }
              st.bullets = nextBullets;

              // Pickups
              const nextPickups: PickupOrb[] = [];
              for (const pk of st.pickups) {
                pk.y += pk.vy;
                if (Math.hypot(pk.x - st.shipX, pk.y - st.shipY) < 26) {
                  playPowerup(muted);
                  if (pk.kind === 'spread') {
                    st.spreadUntil = now + 6000;
                    st.popups.push({ x: st.shipX, y: st.shipY - 24, text: '3X SPREAD!', color: '#facc15', life: 1.1 });
                  } else if (pk.kind === 'overclock') {
                    st.overclockUntil = now + 5000;
                    st.popups.push({ x: st.shipX, y: st.shipY - 24, text: '2X OVERCLOCK!', color: '#facc15', life: 1.1 });
                  } else {
                    st.shipHp = Math.min(4, st.shipHp + 1);
                    st.popups.push({ x: st.shipX, y: st.shipY - 24, text: '+1 SHIELD!', color: '#22c55e', life: 1.1 });
                  }
                  continue;
                }
                if (pk.y < H + 20) {
                  nextPickups.push(pk);
                  ctx.beginPath();
                  ctx.arc(pk.x, pk.y, 13, 0, Math.PI * 2);
                  ctx.fillStyle = pk.kind === 'shield' ? '#22c55e44' : '#facc1544';
                  ctx.fill();
                  ctx.strokeStyle = pk.kind === 'shield' ? '#22c55e' : '#facc15';
                  ctx.lineWidth = 2;
                  ctx.stroke();
                  ctx.fillStyle = '#ffffff';
                  ctx.font = 'bold 9px Inter, sans-serif';
                  ctx.textAlign = 'center';
                  ctx.fillText(pk.kind === 'shield' ? '+HP' : pk.kind === 'spread' ? '3X' : '2X', pk.x, pk.y + 3);
                }
              }
              st.pickups = nextPickups;

              // Draw Player Cyber-Interceptor Ship + Shield Pips
              ctx.beginPath();
              ctx.moveTo(st.shipX, st.shipY - 22);
              ctx.lineTo(st.shipX + 18, st.shipY + 14);
              ctx.lineTo(st.shipX, st.shipY + 6);
              ctx.lineTo(st.shipX - 18, st.shipY + 14);
              ctx.closePath();
              ctx.fillStyle = st.overclockUntil > now ? '#facc15' : '#38bdf8';
              ctx.fill();
              ctx.strokeStyle = '#ffffff';
              ctx.lineWidth = 2;
              ctx.stroke();

              for (let h = 0; h < st.shipHp; h++) {
                ctx.fillStyle = '#22c55e';
                ctx.fillRect(16 + h * 22, H - 24, 16, 8);
              }
            } else if (st.mode === 'flick') {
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

          // Draw Laser Tracer Beams (fade out cleanly in ~180ms)
          st.lasers = st.lasers.filter((l) => l.life > 0);
          for (const l of st.lasers) {
            l.life -= 0.09;
            if (l.life <= 0) continue;
            ctx.globalAlpha = Math.max(0, l.life);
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

          // Particles (capped at 60 for old-laptop 60 FPS smoothness)
          st.particles = st.particles.filter((p) => p.life > 0).slice(-60);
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

          // Highlight selected crosshair style around hardware cursor only when hovering canvas
          if (st.phase === 'playing' && crosshair !== 'cross') {
            const { x: mx, y: my } = mouseRef.current;
            ctx.strokeStyle = st.overclockUntil > now ? '#facc15' : '#38bdf8';
            ctx.lineWidth = 1.8;
            if (crosshair === 'dot') {
              ctx.beginPath();
              ctx.arc(mx, my, 3.5, 0, Math.PI * 2);
              ctx.fillStyle = '#38bdf8';
              ctx.fill();
            } else if (crosshair === 'ring') {
              ctx.beginPath();
              ctx.arc(mx, my, 13, 0, Math.PI * 2);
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
    if (st.mode === 'arena') {
      // Manual click fires an instant twin plasma burst without MISS penalty
      st.bullets.push({ x: st.shipX - 10, y: st.shipY - 22, vx: -0.8, vy: -11, fromPlayer: true, color: '#22d3ee' });
      st.bullets.push({ x: st.shipX + 10, y: st.shipY - 22, vx: 0.8, vy: -11, fromPlayer: true, color: '#22d3ee' });
      playHit(muted, false, 1);
      return;
    }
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
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 cursor-pointer"
              title="Toggle Full-Width Kiosk Arena"
            >
              <Maximize2 className="w-3.5 h-3.5 text-sky-400" />
              {kioskMode ? 'Compact' : 'Expand'}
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
                { id: 'arena', label: 'Skyline Arena (Boss)', icon: Flame },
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
              className="w-full h-full block cursor-crosshair"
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
                  Steer your interceptor or lock onto drones, snag <strong>3X SPREAD / 2X OVERCLOCK</strong> orbs, defeat the <strong>CORE TITAN</strong> boss, and press <strong>SPACE</strong> for EMP shockwave!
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

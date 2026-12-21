/**
 * @fileoverview Archival Copperplate Callouts — Plain-English Floating Labels for the Vocal Tract
 *
 * Nine engraved callouts tethered to the moving anatomy (lips, tongue tip, jaw, vocal folds, lungs,
 * soft palate, tongue back, throat, voice box), each with a live plain-English status driven by the
 * articulatory state and the audio telemetry. Phrase-level holds, hysteresis and minimum dwell
 * times keep fast beat patterns from making the text flicker.
 */

import { clamp, lerp } from '../physics/vocal-tract-model.js';

const SANS = 'Inter, system-ui, -apple-system, "Segoe UI", sans-serif';

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function fmtFreq(hz) {
  if (!Number.isFinite(hz) || hz <= 15) return '—';
  if (hz < 200) return `${Math.round(hz)} Hz`;
  if (hz < 950) return `${Math.round(hz / 10) * 10} Hz`;
  return `${(Math.round(hz / 100) / 10).toFixed(1)} kHz`;
}

const CALLOUT_SPECS = [
  // RIGHT (front of the face), top -> bottom
  {
    id: 'tongueTip',
    color: '#E06C55',
    relatedIds: ['tongueTip'],
    side: 'right',
    title: 'Tongue Tip',
    category: (d, _t, env) => {
      if (env.hissHold > 0) return 'hiss';
      if (env.clickHold > 0) return 'click';
      if (d.tongueTip.value <= 0) return 'sealed';
      return 'idle';
    },
    format: (cat, _env, auto) => {
      if (cat === 'hiss') return 'Hissing past the teeth · Hi-hat';
      if (cat === 'click') return 'Snapped off the ridge · Click';
      if (cat === 'sealed') return 'Sealed on the gum ridge';
      return auto ? 'Waiting for the next hat' : 'Tap = hi-hat · Drag up to seal';
    },
  },
  {
    id: 'lips',
    color: '#E0533D',
    relatedIds: ['lips'],
    side: 'right',
    title: 'Lips',
    category: (d, t, env) => {
      if (t.activeLip) return 'rolling';
      if (env.lipBurstHold > 0) return 'burst';
      if (d.lipAp.value <= 0) return (t.p2 || 0) > 0.3 ? 'loaded' : 'sealed';
      return 'open';
    },
    format: (cat, env, auto) => {
      if (cat === 'rolling') return `Rolling · ${fmtFreq(env.fLip)}`;
      if (cat === 'burst') return 'Burst open · Kick & snare';
      if (cat === 'loaded') return 'Sealed · Pressure building';
      if (cat === 'sealed') return 'Sealed · Resting';
      return auto ? 'Parted between beats' : 'Tap = kick · Drag to seal or pout';
    },
  },
  {
    id: 'jaw',
    color: '#C9B58A',
    relatedIds: ['jaw'],
    side: 'right',
    title: 'Jaw',
    category: (d) => (d.jaw.value > 0.45 ? 'wide' : d.jaw.value > 0.18 ? 'mid' : 'closed'),
    format: (cat, env, auto) => {
      if (cat === 'wide') return `Wide open (${env.jawPct}%) · Bright vowel`;
      if (cat === 'mid') return `Half open (${env.jawPct}%)`;
      return auto ? 'Nearly closed · Tight beat' : 'Tap = rimshot · Drag to open';
    },
  },
  {
    id: 'folds',
    color: '#7C5CE6',
    relatedIds: ['folds'],
    side: 'right',
    title: 'Vocal Folds',
    category: (d, t, env) => {
      if (env.voiceHold > 0) return 'voicing';
      if (d.foldGap.value < -0.1) return 'locked';
      if (d.foldGap.value > 0.3) return 'open';
      return 'ready';
    },
    format: (cat, env, auto) => {
      if (cat === 'voicing') return `Humming · ${fmtFreq(env.f0)}`;
      if (cat === 'locked') return 'Locked shut · Ejective seal';
      if (cat === 'open') return auto ? 'Open · Breath passes freely' : 'Open · Drag inset to voice';
      return 'Close together · Ready to hum';
    },
  },
  {
    id: 'lungs',
    color: '#E3A010',
    relatedIds: ['lungs'],
    side: 'right',
    pinned: true,
    fixedNorm: { nx: 0.31, ny: 0.74 },
    title: 'Lungs (Breath)',
    category: (d) => (d.pLung.value > 0.4 ? 'blow' : d.pLung.value < -0.3 ? 'inhale' : 'idle'),
    format: (cat, env, auto) => {
      if (cat === 'blow') return `Pushing air out · ${env.pLung} kPa`;
      if (cat === 'inhale') return 'Breathing in · Inward sounds';
      return auto ? 'Topping up between beats' : 'Squeeze up to blow · Pull down to inhale';
    },
  },

  // LEFT (back of the head), top -> bottom
  {
    id: 'velum',
    color: '#D9705F',
    relatedIds: ['velum'],
    side: 'left',
    title: 'Soft Palate',
    category: (d) => (d.velum.value > 0.5 ? 'open' : 'sealed'),
    format: (cat, _env, auto) => {
      if (cat === 'open') return 'Lowered · Air & hum through nose';
      return auto ? 'Raised · Sealing the nose' : 'Raised · Drag down for nasal hum';
    },
  },
  {
    id: 'tongueBack',
    color: '#B9503F',
    relatedIds: ['tongueBack', 'tongueBody'],
    side: 'left',
    title: 'Tongue Back & Body',
    category: (d, t, env) => {
      if (env.raspHold > 0) return 'rasp';
      if ((t.p1 || 0) < -0.4) return 'pocket';
      if (d.tongueBack.value <= 0) return 'sealed';
      return 'idle';
    },
    format: (cat, _env, auto) => {
      if (cat === 'rasp') return 'Inward rasp · K snare';
      if (cat === 'pocket') return 'Pulling a vacuum · Click';
      if (cat === 'sealed') return 'Sealed to the soft palate';
      return auto ? 'Shaping the mouth' : 'Tap = inward K · Body tap = click';
    },
  },
  {
    id: 'pharynx',
    color: '#38BDF8',
    relatedIds: ['pharynx'],
    side: 'left',
    title: 'Throat Tube',
    category: () => 'tube',
    format: (_cat, env, auto) =>
      auto ? `Resonant tube ${env.lenCm} cm` : `Drag to resize (${env.lenCm} cm)`,
  },
  {
    id: 'larynx',
    color: '#7FA9BB',
    relatedIds: ['larynx'],
    side: 'left',
    title: 'Voice Box',
    category: (d) => (d.larynxY.value > 0.35 ? 'raised' : d.larynxY.value < -0.35 ? 'lowered' : 'neutral'),
    format: (cat, _env, auto) => {
      if (cat === 'raised') return 'Shot upward · Ejective piston';
      if (cat === 'lowered') return 'Lowered · Loading the piston';
      return auto ? 'Resting height' : 'Tap = 808 · Drag up fast to pop';
    },
  },
];

export class FloatingLabelsRenderer {
  constructor(model) {
    this.model = model;
    this.state = new Map();
    this.statusState = new Map();
    this.hitBoxes = [];
    this.hidden = false;
    this._lastPatternIdx = -1;
    this.env = {
      voiceHold: 0,
      hissHold: 0,
      clickHold: 0,
      raspHold: 0,
      lipBurstHold: 0,
      f0: 120,
      fLip: 30,
      lenCm: '17.0',
      jawPct: 0,
      pLung: '0.0',
    };
  }

  _updateEnv(dt, telem) {
    const d = this.model.dofs;
    const t = telem || {};
    const env = this.env;
    if (this._lastPatternIdx !== this.model.activePatternIndex) {
      this._lastPatternIdx = this.model.activePatternIndex;
      this.statusState.clear();
    }
    const auto = Boolean(this.model.driverPlaying) && this.model.activeGrabs.size === 0;
    const hold = auto ? 0.35 : 0.16;
    const dec = (k) => {
      env[k] = Math.max(0, env[k] - dt);
    };

    if (t.activeV) {
      env.f0 = env.voiceHold > 0 ? lerp(env.f0, t.f0V, 1 - Math.exp(-dt * 12)) : t.f0V;
      env.voiceHold = hold;
    } else dec('voiceHold');
    if (Math.abs(t.burstTip || 0) > 0.2 && (t.burstTip || 0) > 0) env.hissHold = hold;
    else dec('hissHold');
    if ((t.burstTip || 0) < -0.2) env.clickHold = hold;
    else dec('clickHold');
    if ((t.burstBack || 0) < -0.2) env.raspHold = hold;
    else dec('raspHold');
    if (Math.abs(t.burstLips || 0) > 0.3) env.lipBurstHold = hold;
    else dec('lipBurstHold');

    env.fLip = t.fLip || env.fLip;
    env.lenCm = d.tractLenCm.value.toFixed(1);
    env.jawPct = Math.round(d.jaw.value * 100);
    env.pLung = d.pLung.value.toFixed(1);
  }

  _getStatus(spec, dt, telem, isGrabbed) {
    const d = this.model.dofs;
    const auto = Boolean(this.model.driverPlaying) && !isGrabbed;
    const t = telem || {};
    let st = this.statusState.get(spec.id);
    const nextCat = spec.category(d, t, this.env, st ? st.cat : null);
    if (!st) {
      st = { cat: nextCat, pending: nextCat, pendingHold: 0, dwell: 99, textDwell: 99, text: spec.format(nextCat, this.env, auto) };
      this.statusState.set(spec.id, st);
      return st.text;
    }
    st.dwell += dt;
    st.textDwell += dt;
    if (isGrabbed) {
      st.cat = nextCat;
      if (st.textDwell >= 0.06) {
        st.text = spec.format(st.cat, this.env, false);
        st.textDwell = 0;
      }
      return st.text;
    }
    const minDwell = auto ? 0.3 : 0.2;
    const confirm = auto ? 0.04 : 0.04;
    let changed = false;
    if (nextCat !== st.cat) {
      if (st.pending === nextCat) st.pendingHold += dt;
      else {
        st.pending = nextCat;
        st.pendingHold = dt;
      }
      if (st.dwell >= minDwell && st.pendingHold >= confirm) {
        st.cat = nextCat;
        st.dwell = 0;
        st.pendingHold = 0;
        changed = true;
      }
    } else {
      st.pending = st.cat;
      st.pendingHold = 0;
    }
    if (changed || st.textDwell >= (auto ? 0.5 : 0.1)) {
      const cand = spec.format(st.cat, this.env, auto);
      if (cand !== st.text) {
        st.text = cand;
        st.textDwell = 0;
      }
    }
    return st.text;
  }

  render(ctx, dt, audioTelemetry) {
    const lay = this.model.layout;
    if (!lay.withLabels) {
      this.hitBoxes = [];
      return;
    }
    if (this.hidden) {
      this.hitBoxes = [];
      return;
    }
    const st = lay.stage || { x: 0, y: 0, w: lay.width, h: lay.height };
    const safeDt = clamp(dt, 0.001, 0.05);
    const follow = 1.0 - Math.exp(-safeDt * 14.0);
    this._updateEnv(safeDt, audioTelemetry);

    const u = lay.uiScale || 1; // UI density (matches the DOM panels' zoom)
    const leftColX = this.model.toScreen(-0.58, 0).x - 14 * u;
    const rightColX = this.model.toScreen(0.70, 0).x + 14 * u;
    const minSpacing = 50 * u;
    const top = st.y + 44 * u;
    const bottom = st.y + st.h - 30 * u;

    const leftGroup = [];
    const rightGroup = [];
    for (const spec of CALLOUT_SPECS) {
      const an = this.model.getPartAnchorNorm(spec.id);
      const anchorPt = this.model.toScreen(an.nx, an.ny);
      let desiredY = anchorPt.y;
      if (spec.pinned && spec.fixedNorm) desiredY = this.model.toScreen(spec.fixedNorm.nx, spec.fixedNorm.ny).y;
      desiredY = clamp(desiredY, top, bottom);
      const desiredX = spec.side === 'left' ? leftColX : rightColX;
      let s2 = this.state.get(spec.id);
      if (!s2) {
        s2 = { x: desiredX, y: desiredY };
        this.state.set(spec.id, s2);
      } else {
        s2.x = lerp(s2.x, desiredX, follow);
        s2.y = spec.pinned ? desiredY : lerp(s2.y, desiredY, follow);
      }
      (spec.side === 'left' ? leftGroup : rightGroup).push({ spec, anchorPt, st: s2 });
    }
    leftGroup.sort((a, b) => a.anchorPt.y - b.anchorPt.y);
    rightGroup.sort((a, b) => (a.spec.pinned ? 1 : 0) - (b.spec.pinned ? 1 : 0) || a.anchorPt.y - b.anchorPt.y);
    this._resolveVerticalSpacing(leftGroup, top, bottom, minSpacing);
    this._resolveVerticalSpacing(rightGroup, top, bottom, minSpacing);

    this.hitBoxes = [];
    ctx.save();
    for (const item of [...rightGroup, ...leftGroup]) {
      const { spec, anchorPt, st: s2 } = item;
      const isLeft = spec.side === 'left';
      let active = spec.relatedIds.includes(this.model.hoveredPart);
      let grabbed = false;
      for (const g of this.model.activeGrabs.values()) {
        if (spec.relatedIds.includes(g.partId)) {
          active = true;
          grabbed = !g.armed;
        }
      }
      const status = this._getStatus(spec, safeDt, audioTelemetry, grabbed);
      ctx.font = `600 ${12.5 * u}px ${SANS}`;
      const tw = ctx.measureText(spec.title).width;
      ctx.font = `400 ${11.5 * u}px ${SANS}`;
      const sw = ctx.measureText(status).width;
      const w = Math.min(250 * u, Math.max(tw, sw) + 34 * u);
      const h = 40 * u;
      const x = isLeft ? s2.x - w : s2.x;
      const y = s2.y - h / 2;
      const edgeX = isLeft ? x + w : x;

      // leader
      ctx.strokeStyle = active ? '#0E7C99' : 'rgba(110, 124, 140, 0.55)';
      ctx.lineWidth = active ? 1.4 : 1;
      ctx.beginPath();
      ctx.moveTo(anchorPt.x, anchorPt.y);
      const elbowX = isLeft ? edgeX + 18 * u : edgeX - 18 * u;
      ctx.lineTo(elbowX, s2.y);
      ctx.lineTo(edgeX, s2.y);
      ctx.stroke();
      ctx.fillStyle = active ? '#0E7C99' : '#18202B';
      ctx.beginPath();
      ctx.arc(anchorPt.x, anchorPt.y, (active ? 4 : 3) * u, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // pill
      ctx.shadowColor = 'rgba(30, 41, 59, 0.10)';
      ctx.shadowBlur = 14 * u;
      ctx.shadowOffsetY = 4 * u;
      ctx.fillStyle = active ? '#FFFFFF' : 'rgba(255, 255, 255, 0.92)';
      roundRect(ctx, x, y, w, h, 14 * u);
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.strokeStyle = active ? '#0E7C99' : '#E2E7ED';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = spec.color || '#18202B';
      ctx.beginPath();
      ctx.arc(x + 14 * u, y + 14.5 * u, 3.5 * u, 0, Math.PI * 2);
      ctx.fill();
      ctx.textAlign = 'left';
      ctx.fillStyle = '#18202B';
      ctx.font = `600 ${12.5 * u}px ${SANS}`;
      ctx.fillText(spec.title, x + 24 * u, y + 18.5 * u, w - 30 * u);
      ctx.fillStyle = active ? '#0E7C99' : '#5B6675';
      ctx.font = `400 ${11.5 * u}px ${SANS}`;
      ctx.fillText(status, x + 14 * u, y + 33 * u, w - 22 * u);

      this.hitBoxes.push({ partId: spec.id, x, y, w, h });
    }
    ctx.restore();
  }

  _resolveVerticalSpacing(group, minY, maxY, minSpacing) {
    if (group.length === 0) return;
    const last = group[group.length - 1];
    if (last.spec.pinned) {
      if (group.length > 1) {
        this._resolveVerticalSpacing(group.slice(0, -1), minY, Math.min(maxY, last.st.y - minSpacing), minSpacing);
      }
      return;
    }
    for (let iter = 0; iter < 5; iter++) {
      group[0].st.y = Math.max(minY, group[0].st.y);
      for (let i = 1; i < group.length; i++) {
        const minAllowed = group[i - 1].st.y + minSpacing;
        if (group[i].st.y < minAllowed) group[i].st.y = minAllowed;
      }
      group[group.length - 1].st.y = Math.min(maxY, group[group.length - 1].st.y);
      for (let i = group.length - 2; i >= 0; i--) {
        const maxAllowed = group[i + 1].st.y - minSpacing;
        if (group[i].st.y > maxAllowed) group[i].st.y = maxAllowed;
      }
    }
  }
}

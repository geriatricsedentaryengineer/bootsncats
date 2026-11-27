/**
 * @fileoverview Archival Copperplate Callouts — Plain-English Floating Labels for the Vocal Tract
 *
 * Nine engraved callouts tethered to the moving anatomy (lips, tongue tip, jaw, vocal folds, lungs,
 * soft palate, tongue back, throat, voice box), each with a live plain-English status driven by the
 * articulatory state and the audio telemetry. Phrase-level holds, hysteresis and minimum dwell
 * times keep fast beat patterns from making the text flicker.
 */

import { clamp, lerp } from '../physics/vocal-tract-model.js';

const SERIF_STACK = '"Iowan Old Style", "Palatino Linotype", "Book Antiqua", Palatino, Georgia, serif';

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
    relatedIds: ['lungs'],
    side: 'right',
    pinned: true,
    fixedNorm: { nx: 0.2, ny: 0.5 },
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
    relatedIds: ['pharynx'],
    side: 'left',
    title: 'Throat Tube',
    category: () => 'tube',
    format: (_cat, env, auto) =>
      auto ? `Resonant tube ${env.lenCm} cm` : `Drag to resize (${env.lenCm} cm)`,
  },
  {
    id: 'larynx',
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
    const {
      width,
      height,
      cx,
      scale,
      isPortrait = false,
      uiScale = 1,
      safeSide = 24,
      selectorY = 64,
      selectorH = 26,
      kymoY = height - 130,
      kymoYNatural = kymoY,
    } = this.model.layout;

    if ((!isPortrait && width < 660) || (isPortrait && width < 280)) {
      this.hitBoxes = [];
      return;
    }
    if (this._lastIsPortrait !== isPortrait) {
      this._lastIsPortrait = isPortrait;
      this.statusState.clear();
      this.state.clear();
    }

    const u = isPortrait ? uiScale : 1;
    const isPad = Boolean(this.model.currentPattern?.isBeatPad);
    const compact = !isPortrait && width < 1100;
    const safeDt = clamp(dt, 0.001, 0.05);
    const follow = 1.0 - Math.exp(-safeDt * 14.0);
    this._updateEnv(safeDt, audioTelemetry);

    let leftColX;
    let rightColX;
    let minSpacing;
    let leftTop;
    let rightTop;
    let leftBottom;
    let rightBottom;

    if (isPortrait) {
      leftColX = clamp(cx - scale * 0.49, safeSide + Math.round(52 * u), cx - Math.round(60 * u));
      rightColX = clamp(cx + scale * 0.46, cx + Math.round(60 * u), width - safeSide - Math.round(60 * u));
      minSpacing = Math.round(19 * u);
      leftTop = selectorY + selectorH + Math.round(16 * u);
      rightTop = leftTop;
      leftBottom = this.model.layout.cy + scale * 0.2;
      rightBottom = isPad ? kymoY - Math.round(150 * u) : kymoYNatural - Math.round(16 * u);
    } else {
      leftColX = cx - scale * 0.5 - 10;
      rightColX = cx + scale * 0.47 + 14;
      minSpacing = compact ? 46 : 52;
      leftTop = leftColX - 220 < 260 ? 64 + 7 * 43 + 40 : 60;
      rightTop = 50;
      leftBottom = height - 210;
      rightBottom = height - 210;
    }

    const leftGroup = [];
    const rightGroup = [];
    for (const spec of CALLOUT_SPECS) {
      const anchorNorm = this.model.getPartAnchorNorm(spec.id);
      const anchorPt = this.model.toScreen(anchorNorm.nx, anchorNorm.ny);
      let st = this.state.get(spec.id);
      let desiredX = spec.side === 'left' ? leftColX : rightColX;
      let desiredY = anchorPt.y;
      if (spec.pinned && spec.fixedNorm) {
        desiredY = this.model.toScreen(spec.fixedNorm.nx, spec.fixedNorm.ny).y;
      }
      desiredY = clamp(desiredY, spec.side === 'left' ? leftTop : rightTop, spec.side === 'left' ? leftBottom : rightBottom);
      if (!st) {
        st = { x: desiredX, y: desiredY };
        this.state.set(spec.id, st);
      } else {
        st.x = lerp(st.x, desiredX, follow);
        st.y = spec.pinned ? desiredY : lerp(st.y, desiredY, follow);
      }
      const item = { spec, anchorPt, st };
      if (spec.side === 'left') leftGroup.push(item);
      else rightGroup.push(item);
    }
    this._resolveVerticalSpacing(leftGroup, leftTop, leftBottom, minSpacing);
    this._resolveVerticalSpacing(rightGroup, rightTop, rightBottom, minSpacing);

    this.hitBoxes = [];
    ctx.save();
    for (const item of [...rightGroup, ...leftGroup]) {
      const { spec, anchorPt, st } = item;
      const isLeft = spec.side === 'left';
      let active = spec.relatedIds.includes(this.model.hoveredPart);
      let grabbed = false;
      for (const g of this.model.activeGrabs.values()) {
        if (spec.relatedIds.includes(g.partId)) {
          active = true;
          grabbed = !g.armed;
        }
      }

      const shelfLen = (isPortrait ? 6.5 : 16) * u;
      const linePad = (isPortrait ? 3.2 : 5.5) * u;
      const lineEndX = isLeft ? st.x + linePad : st.x - linePad;
      const availDx = isLeft ? anchorPt.x - lineEndX : lineEndX - anchorPt.x;
      const hasShelf = availDx > 3.5 * u;
      const effShelf = hasShelf ? Math.min(shelfLen, availDx * 0.42) : 0;
      const elbowX = isLeft ? lineEndX + effShelf : lineEndX - effShelf;

      ctx.strokeStyle = active ? '#A83B24' : isPortrait ? 'rgba(84, 68, 50, 0.36)' : 'rgba(84, 68, 50, 0.44)';
      ctx.lineWidth = (active ? (isPortrait ? 0.9 : 1.2) : isPortrait ? 0.44 : 0.8) * u;
      ctx.setLineDash(isPortrait ? [1.5 * u, 1.7 * u] : [2.3 * u, 2.0 * u]);
      ctx.beginPath();
      ctx.moveTo(anchorPt.x, anchorPt.y);
      if (hasShelf) ctx.lineTo(elbowX, st.y);
      ctx.lineTo(lineEndX, st.y);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = active ? '#C84B31' : '#FAF5E8';
      ctx.strokeStyle = active ? '#7D2614' : isPortrait ? 'rgba(78, 61, 44, 0.72)' : '#4E3D2C';
      ctx.lineWidth = (isPortrait ? 0.65 : 1.1) * u;
      ctx.beginPath();
      ctx.arc(anchorPt.x, anchorPt.y, (active ? (isPortrait ? 2.2 : 3.5) : isPortrait ? 1.35 : 2.3) * u, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.save();
      ctx.shadowColor = 'rgba(247, 241, 229, 0.94)';
      ctx.shadowBlur = 4.0 * u;
      ctx.textAlign = isLeft ? 'right' : 'left';
      const textX = st.x;
      const titlePx = isPortrait ? (8.4 * u).toFixed(1) : compact ? '12.5' : '13.5';
      const subPx = compact ? '11' : '12';
      const maxTextW = isPortrait
        ? Math.max(46 * u, isLeft ? textX - safeSide * 0.55 : width - safeSide * 0.55 - textX)
        : undefined;
      ctx.font = `600 ${titlePx}px ${SERIF_STACK}`;
      ctx.fillStyle = active ? '#9A321C' : '#261E16';
      const title = isPortrait && spec.title.includes('&') ? 'Tongue Back' : spec.title;
      if (isPortrait) {
        ctx.textBaseline = 'middle';
        ctx.fillText(title, textX, st.y + 0.5 * u, maxTextW);
        ctx.textBaseline = 'alphabetic';
      } else {
        ctx.fillText(title, textX, st.y - 3);
        const sub = this._getStatus(spec, safeDt, audioTelemetry, grabbed);
        ctx.font = `italic ${subPx}px ${SERIF_STACK}`;
        ctx.fillStyle = active ? '#AE432A' : '#5E4E3D';
        ctx.fillText(sub, textX, st.y + 13);
      }
      ctx.restore();

      const boxW = isPortrait ? maxTextW || 74 * u : compact ? 170 : 210;
      const boxH = isPortrait ? 16 * u : 34;
      this.hitBoxes.push({
        partId: spec.id,
        x: isLeft ? textX - boxW : textX - 4 * u,
        y: st.y - (isPortrait ? 8 * u : 18),
        w: boxW + 8 * u,
        h: boxH,
      });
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

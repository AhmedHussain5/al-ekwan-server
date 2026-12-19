/* لعبة الإخوان — سيرفر اللعب الجماعي أونلاين
   Node.js + Socket.IO — السيرفر هو المرجع (Server Authoritative):
   - يولّد المضمار ويشغّل الفيزياء والكمبيوتر.
   - يستقبل من الجوالات أوامر فقط (قفز / انزلاق / قوة) وليس مواقع.
   - يحسب الاصطدام والسقوط ووقت الوصول والترتيب بنفسه.
   - يرسل لقطات الحالة ٢٠ مرة بالثانية لكل لاعب. */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const { Server } = require('socket.io');
/* ---------- محرك السباق (نفس المحرك اللي داخل index.html) ---------- */
const E = (() => { const module = { exports: {} };
/* لعبة الإخوان — المحرك المشترك بين المتصفح والسيرفر
   فيزياء السباق، توليد المضمار، ذكاء الكمبيوتر، وحفظ/استرجاع حالة العدّاء.
   ما فيه أي رسم أو صوت: كل الأحداث تطلع عن طريق w.ev(type, runner, data). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.EkwanEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const C = { BASE: 320, GRAV: 1900, JV: 650, DJV: 600, BOOSTF: 1.7, STAND_H: 52, SLIDE_H: 24, STEP: 1 / 120, COYOTE: .1, JBUF: .13, ACC: 7, DEC: 22 };
  const DIFF = { easy: { sp: .86, miss: .26, rescue: .45 }, normal: { sp: .95, miss: .1, rescue: .85 }, hard: { sp: 1.01, miss: .03, rescue: 1 } };
  const POWERS = ['boost', 'shield', 'zap', 'oil', 'jump', 'magnet'];
  const STAGES = ['forest', 'snow', 'desert', 'volcano', 'city', 'saudi'];
  /* كل مرحلة لها مناطقها وعقبتها الخاصة */
  const STAGE_CFG = {
    forest: { zones: [['mud', 1.2], ['spring', .8], ['pad', .6]], special: null },
    snow: { zones: [['ice', 1.4], ['spring', .7], ['pad', .5]], special: null },
    desert: { zones: [['quick', 1.3], ['spring', .7], ['pad', .7]], special: null },
    volcano: { zones: [['spring', .9], ['pad', .6]], special: 'fire' },
    city: { zones: [['pad', 1.3], ['spring', .8]], special: 'laser' },
    saudi: { zones: [['quick', 1.1], ['spring', .8], ['pad', .6]], special: 'fire' }
  };
  const isOn = (o, t) => !o.spd || Math.sin(t * o.spd + o.ph) > -.15;
  const MAGNET_R = 190;
  const LENGTHS = { short: 6500, medium: 9000, long: 12500 };

  /* ---------- المضمار ---------- */
  function genTrack(lengthKey, stage, rng) {
    rng = rng || Math.random;
    if (!STAGE_CFG[stage]) stage = STAGES[Math.floor(rng() * STAGES.length)];
    const cfg = STAGE_CFG[stage];
    const L = LENGTHS[lengthKey] || LENGTHS.medium;
    const T = { L, stage, obs: [], pits: [], plats: [], zones: [], boxes: [], coins: [] };
    const PAT = [['hurdle', 3], ['spike', 2.2], ['wall', 1.4], ['bar', 2.2], ['pitA', 1.6], ['pitB', .9], ['combo', 1.1]].concat(cfg.zones);
    if (cfg.special) PAT.push([cfg.special, 2.6]);
    const coinLine = (a, b) => { if (b - a < 140) return; const n = Math.min(7, Math.floor((b - a) / 36)); const st = (b - a - (n - 1) * 36) / 2; for (let k = 0; k < n; k++) T.coins.push({ x: Math.round(a + st + k * 36), y: 22 }); };
    const coinArc = (cx) => { for (let k = -2; k <= 2; k++) T.coins.push({ x: Math.round(cx + k * 30), y: Math.round(78 + (4 - k * k) * 9) }); };
    const tot = PAT.reduce((a, b) => a + b[1], 0);
    let x = 720, prevEnd = 260, lastBox = 0, last = '', guard = 0;
    const box = (bx, by) => { T.boxes.push({ i: T.boxes.length, x: Math.round(bx), y: by, ph: +(rng() * 6).toFixed(2) }); lastBox = bx; };
    const ob = o => { o.id = T.obs.length; T.obs.push(o); };
    const zone = (type, zx, w) => T.zones.push({ i: T.zones.length, type, x: zx, w });
    while (x < L - 750 && guard++ < 600) {
      let r = rng() * tot, type = 'hurdle';
      for (const [t, w] of PAT) { if ((r -= w) <= 0) { type = t; break; } }
      if (type === last && type !== 'hurdle') continue;
      last = type;
      x = Math.round(x);
      if (x - lastBox > 620 && x - prevEnd > 230) box((prevEnd + x) / 2, rng() < .55 ? 34 : 98);
      let end = x;
      switch (type) {
        case 'hurdle': ob({ type, x, w: 30, h: 44 }); end = x + 30; if (rng() < .45) coinArc(x + 15); break;
        case 'spike': ob({ type, x, w: 72, h: 22 }); end = x + 72; if (rng() < .45) coinArc(x + 36); break;
        case 'fire': ob({ type, x, w: 34, h: 46, spd: +(2.6 + rng() * .8).toFixed(3), ph: +(rng() * 6).toFixed(3) }); end = x + 34; break;
        case 'laser': ob({ type, x, w: 20, h: 0, bot: 36, top: 290, spd: +(2.4 + rng() * .8).toFixed(3), ph: +(rng() * 6).toFixed(3) }); end = x + 20; break;
        case 'ice': zone('ice', x, 260); end = x + 260; coinLine(x + 20, x + 240); break;
        case 'quick': zone('quick', x, 200); end = x + 200; break;
        case 'wall': ob({ type, x, w: 30, h: 120 }); end = x + 30; break;
        case 'bar': ob({ type, x, w: 56, h: 0, bot: 36, top: 290 }); end = x + 56; break;
        case 'combo':
          ob({ type: 'hurdle', x, w: 30, h: 44 });
          ob({ type: 'bar', x: x + 310, w: 56, h: 0, bot: 36, top: 290 }); end = x + 366; break;
        case 'pitA': {
          const p = { i: T.pits.length, x, w: 300 }; T.pits.push(p);
          const ax = rng() < .5 ? 'y' : 'x';
          T.plats.push({ i: T.plats.length, pit: p.i, bx: x + 100, by: 46, w: 100, axis: ax, amp: ax === 'y' ? 22 : 24, spd: +(2.1 + rng() * .6).toFixed(3), ph: +(rng() * 6).toFixed(3) });
          end = x + 360; break;
        }
        case 'pitB': {
          const p = { i: T.pits.length, x, w: 480 }; T.pits.push(p);
          T.plats.push({ i: T.plats.length, pit: p.i, bx: x + 100, by: 46, w: 95, axis: 'y', amp: 14, spd: 2.4, ph: +(rng() * 6).toFixed(3) });
          T.plats.push({ i: T.plats.length, pit: p.i, bx: x + 300, by: 62, w: 95, axis: 'y', amp: 16, spd: 2.0, ph: +(rng() * 6).toFixed(3) });
          if (rng() < .6) box(x + 245, 150);
          end = x + 540; break;
        }
        case 'mud': zone('mud', x, 230); end = x + 230; break;
        case 'spring': zone('spring', x, 44); box(x + 200, 235); end = x + 420; break;
        case 'pad': zone('pad', x, 70); end = x + 270; break;
      }
      prevEnd = end;
      x = end + 320 + rng() * 200;
      if (rng() < .6) coinLine(end + 70, x - 70);
    }
    T.coins = T.coins.filter(c => !T.pits.some(p => c.y < 40 && c.x > p.x - 10 && c.x < p.x + p.w + 10) && c.x < L - 200)
      .sort((a, b) => a.x - b.x).map((c, i) => ({ i, x: c.x, y: c.y }));
    return T;
  }
  function platPos(p, t) {
    const o = Math.sin(t * p.spd + p.ph) * p.amp;
    return p.axis === 'x' ? [p.bx + o, p.by] : [p.bx, p.by + o];
  }

  /* ---------- العالم والعدّاء ---------- */
  function createWorld(track, o) {
    o = o || {};
    const w = {
      L: track.L, stage: track.stage || 'forest', obs: track.obs, pits: track.pits, plats: track.plats, zones: track.zones, boxes: track.boxes, coins: track.coins || [],
      traps: [], runners: [], t: 0, authority: o.authority !== false, rng: o.rng || Math.random,
      diff: DIFF[o.diff] ? o.diff : 'normal', ev: o.ev || function () {}, mute: false
    };
    for (const p of w.plats) { const q = platPos(p, 0); p.cx = q[0]; p.cy = q[1]; }
    return w;
  }
  function mkRunner(c, human, pid, idx) {
    return {
      c, human, pid, idx, x: -idx * 10, y: 0, vy: 0, vx: 0, ground: true, plat: null, jumps: 0, slideT: 0, stun: 0, boost: 0,
      shield: 0, inv: 0, spin: 0, fallT: 0, fallPit: null, pitFails: {}, power: null, done: false, time: 0, sm: 1,
      passed: new Set(), taken: new Set(), zused: new Set(), gotCoin: new Set(), coins: 0, xjump: 0, magnet: 0, spd: 0, airT: 0, jbuf: 0, dist: 0, lane: idx % 5, ai: {}, frozen: false, rankAtFinish: 0
    };
  }
  const emit = (w, type, r, d) => { if (!w.mute) w.ev(type, r, d || {}); };
  function pitAt(w, x) { for (const p of w.pits) if (x > p.x + 8 && x < p.x + p.w - 8) return p; return null; }

  /* ---------- الأفعال ---------- */
  /* قفز مع «وقت سماح» بعد ترك الأرض، وذاكرة ضغطة قبل الهبوط بلحظة */
  function jump(w, r) {
    if (r.fallT > 0 || r.done || r.frozen) return false;
    if (r.stun > 0) { if (r.stun < .2) { r.jbuf = C.JBUF; return 'buf'; } return false; }
    const onSup = r.ground || r.plat;
    if (onSup || (r.jumps === 0 && r.airT < C.COYOTE)) { r.vy = C.JV; r.ground = false; r.plat = null; r.jumps = 1; r.slideT = 0; r.jbuf = 0; emit(w, 'jump', r); return true; }
    if (r.jumps === 0) r.jumps = 1;
    if (r.jumps < (r.xjump > 0 ? 3 : 2)) { r.vy = C.DJV; r.jumps++; r.spin = .45; r.slideT = 0; r.jbuf = 0; emit(w, r.jumps > 2 ? 'tjump' : 'djump', r); return true; }
    r.jbuf = C.JBUF; return 'buf';
  }
  function slide(w, r) {
    if (r.stun > 0 || r.fallT > 0 || r.done || r.frozen || r.slideT > .2) return false;
    r.slideT = .65; r.spin = 0;
    if (!(r.ground || r.plat)) r.vy = Math.min(r.vy, -560);
    emit(w, 'slide', r); return true;
  }
  function usePower(w, r) {
    if (!r.power || r.fallT > 0 || r.done || r.frozen) return false;
    const p = r.power; r.power = null;
    const d = { p };
    if (p === 'boost') r.boost = 2.2;
    else if (p === 'shield') r.shield = 8;
    else if (p === 'jump') r.xjump = 9;
    else if (p === 'magnet') r.magnet = 8;
    else if (p === 'zap') {
      d.hit = []; d.blocked = [];
      for (const o of w.runners) {
        if (o === r || o.done || o.x <= r.x || o.x > r.x + 1400 || o.fallT > 0 || o.frozen) continue;
        if (o.shield > 0) { o.shield = 0; d.blocked.push(o.idx); }
        else if (o.inv <= 0) { o.stun = Math.max(o.stun, 1.1); o.boost = 0; o.slideT = 0; d.hit.push(o.idx); }
      }
    } else if (p === 'oil') {
      const tr = { id: w.traps.length, x: Math.round(r.x - 55), owner: r.idx, alive: true };
      w.traps.push(tr); d.trap = tr;
    }
    emit(w, 'power', r, d); return true;
  }
  /* توزيع القدرات حسب المركز: المتصدر ياخذ قدرات دفاعية، والمتأخر ياخذ قدرات تساعده يلحق */
  function pickPower(w, r) {
    let ahead = 0, n = 0;
    for (const o of w.runners) { if (o === r || o.frozen) continue; n++; if (o.done || o.x > r.x) ahead++; }
    const f = n ? ahead / n : .5;
    //            boost shield zap oil jump magnet
    const Wt = f < .25 ? [12, 30, 0, 10, 26, 22] : f < .7 ? [22, 16, 16, 14, 16, 16] : [30, 8, 28, 10, 14, 10];
    let x = w.rng() * Wt.reduce((a, b) => a + b, 0);
    for (let i = 0; i < Wt.length; i++) { if ((x -= Wt[i]) <= 0) return POWERS[i]; }
    return 'boost';
  }
  function hitObstacle(w, r, o) {
    r.passed.add(o.id);
    if (r.inv > 0) return;
    if (r.shield > 0) { r.shield = 0; emit(w, 'pop', r); return; }
    r.stun = .8; r.boost = 0; r.slideT = 0; r.spin = 0; r.jbuf = 0; r.spd = 0; r.x = o.x - 20; r.vy = Math.max(r.vy, 260); r.ground = false; r.plat = null;
    emit(w, 'hit', r, { o: o.id });
  }
  function land(w, r, hard) { r.ground = true; r.jumps = 0; r.spin = 0; if (hard) emit(w, 'land', r); }
  function startFall(w, r, pit) {
    r.fallT = 1.1; r.fallPit = pit; r.stun = 0; r.boost = 0; r.slideT = 0; r.spin = 0; r.plat = null; r.ground = false;
    emit(w, 'fall', r, { p: pit.i });
  }
  function respawn(w, r) {
    const p = r.fallPit; r.pitFails[p.i] = (r.pitFails[p.i] || 0) + 1;
    r.x = r.pitFails[p.i] >= 2 ? p.x + p.w + 14 : p.x - 34;
    r.y = 0; r.vy = 0; r.ground = true; r.plat = null; r.jumps = 0; r.inv = 1.3; r.fallT = 0; r.fallPit = null; r.spd = C.BASE * .5; r.airT = 0; r.jbuf = 0;
    emit(w, 'respawn', r);
  }

  /* ---------- خطوة فيزياء لعدّاء واحد ---------- */
  function stepRunner(w, r, dt, t) {
    if (r.frozen) { r.vx = 0; return; }
    if (r.fallT > 0) {
      r.fallT -= dt; r.vy = Math.max(-260, r.vy - C.GRAV * dt); r.y = Math.max(-75, r.y + r.vy * dt);
      if (r.fallT <= 0) respawn(w, r);
      return;
    }
    if (r.stun > 0) r.stun -= dt;
    if (r.boost > 0) r.boost -= dt;
    if (r.shield > 0) r.shield -= dt;
    if (r.inv > 0) r.inv -= dt;
    if (r.slideT > 0) r.slideT -= dt;
    if (r.spin > 0) r.spin -= dt;
    if (r.xjump > 0) r.xjump -= dt;
    if (r.jbuf > 0) r.jbuf -= dt;
    if (r.magnet > 0) r.magnet -= dt;
    if (!r.human && !r.done && w.authority) aiThink(w, r, dt, t);
    let sp = C.BASE * r.sm;
    if (r.boost > 0) sp *= C.BOOSTF;
    const onSup = r.ground || r.plat;
    let inMud = false, zf = 1;
    for (const z of w.zones) {
      if (r.x <= z.x || r.x >= z.x + z.w) continue;
      if (z.type === 'mud') { inMud = true; zf = .55; } else if (z.type === 'quick') { inMud = true; zf = .5; } else if (z.type === 'ice') zf = 1.25;
    }
    if (onSup) sp *= zf;
    if (r.stun > 0) sp = 0;
    if (r.done) sp = C.BASE * Math.max(0, .7 - (t - r.time) * .55);
    // تسارع وتباطؤ طبيعي بدل القفزات المفاجئة بالسرعة
    r.spd += (sp - r.spd) * Math.min(1, dt * (sp > r.spd ? C.ACC : C.DEC));
    if (Math.abs(sp - r.spd) < .5) r.spd = sp;
    r.vx = r.spd; r.inMud = inMud;
    r.x += r.spd * dt; r.dist += r.spd * dt;
    const prevY = r.y, wasSup = r.ground || !!r.plat;
    if (r.plat) {
      const p = r.plat, a = platPos(p, t), b = platPos(p, t - dt);
      r.x += a[0] - b[0];
      if (r.x < a[0] - 6 || r.x > a[0] + p.w + 6) { r.plat = null; r.ground = false; }
      else { r.y = a[1]; r.vy = 0; }
    }
    if (!r.plat) {
      r.vy -= C.GRAV * dt * (r.slideT > 0 && !r.ground ? 1.8 : 1);
      r.y += r.vy * dt;
      let landed = false;
      if (r.vy <= 0) {
        for (const p of w.plats) {
          const a = platPos(p, t);
          if (r.x > a[0] - 6 && r.x < a[0] + p.w + 6 && prevY >= a[1] - 2 && r.y <= a[1]) {
            r.y = a[1]; r.vy = 0; r.plat = p; land(w, r, !wasSup); r.ground = false; landed = true; break;
          }
        }
      }
      if (!landed) {
        if (r.y <= 0) {
          const pit = pitAt(w, r.x);
          if (!pit) { const hard = !r.ground; r.y = 0; r.vy = 0; if (hard) land(w, r, prevY > 2); r.ground = true; }
          else { r.ground = false; if (r.y < -26) { startFall(w, r, pit); return; } }
        } else r.ground = false;
      }
    }
    if (r.ground || r.plat) { r.airT = 0; if (r.jbuf > 0 && r.stun <= 0 && !r.done) jump(w, r); } else r.airT += dt;
    if (r.done) return;
    const hgt = r.slideT > 0 ? (r.ground || r.plat ? C.SLIDE_H : 30) : C.STAND_H;
    for (const o of w.obs) {
      if (o.x > r.x + 30) break;
      if (r.passed.has(o.id) || o.x + o.w < r.x - 20) continue;
      if (r.x + 10 > o.x && r.x - 10 < o.x + o.w) {
        if (!isOn(o, t)) continue;
        const hit = o.type === 'bar' || o.type === 'laser' ? (r.y + hgt > o.bot + 2 && r.y < o.top) : (r.y < o.h - 3);
        if (hit) hitObstacle(w, r, o);
      }
    }
    for (const z of w.zones) {
      if (r.x < z.x - 10 || r.x > z.x + z.w + 10 || r.zused.has(z.i)) continue;
      if (z.type === 'spring' && r.y < 4 && r.x > z.x - 4 && r.x < z.x + z.w + 4) {
        r.zused.add(z.i); r.vy = 1060; r.ground = false; r.plat = null; r.jumps = 1; r.slideT = 0;
        emit(w, 'spring', r, { z: z.i });
      } else if (z.type === 'pad' && r.ground && r.x > z.x && r.x < z.x + z.w) {
        r.zused.add(z.i); r.boost = Math.max(r.boost, 1.3); emit(w, 'pad', r, { z: z.i });
      }
    }
    const mag = r.magnet > 0, MR2 = MAGNET_R * MAGNET_R, cy = r.y + 26;
    for (const b of w.boxes) {
      if (r.taken.has(b.i) || Math.abs(r.x - b.x) > (mag ? MAGNET_R : 26)) continue;
      const dx = b.x - r.x, dy = b.y - cy;
      if (mag ? dx * dx + dy * dy < MR2 : (r.y < b.y + 18 && r.y + hgt > b.y - 18)) {
        r.taken.add(b.i);
        if (w.authority && !r.power) r.power = pickPower(w, r);
        emit(w, 'box', r, { b: b.i });
      }
    }
    const reach = mag ? MAGNET_R : 22;
    for (const c of w.coins) {
      if (c.x > r.x + reach) break;
      if (c.x < r.x - reach || r.gotCoin.has(c.i)) continue;
      const dx = c.x - r.x, dy = c.y - cy;
      if (mag ? dx * dx + dy * dy < MR2 : (Math.abs(dx) < 20 && c.y > r.y - 8 && c.y < r.y + hgt + 8)) {
        r.gotCoin.add(c.i); r.coins++;
        emit(w, 'coin', r, { c: c.i });
        if (r.coins % 10 === 0) { r.boost = Math.max(r.boost, .7); emit(w, 'combo', r, { n: r.coins }); }
      }
    }
    for (const tr of w.traps) {
      if (!tr || !tr.alive || tr.owner === r.idx || r.y > 8 || Math.abs(r.x - tr.x) > 24) continue;
      tr.alive = false;
      if (r.shield > 0) { r.shield = 0; emit(w, 'pop', r); }
      else if (r.inv <= 0) { r.stun = 1; r.boost = 0; r.slideT = 0; emit(w, 'slip', r, { tr: tr.id }); }
    }
    if (r.x >= w.L) {
      const over = (r.x - w.L) / Math.max(1, r.vx);
      r.time = t - over; r.done = true; r.stun = 0; r.slideT = 0;
      let rank = 1; for (const o of w.runners) if (o !== r && o.done && o.time < r.time) rank++;
      r.rankAtFinish = rank;
      emit(w, 'finish', r, { time: r.time, rank });
    }
  }
  function step(w, dt) { w.t += dt; for (const r of w.runners) stepRunner(w, r, dt, w.t); }

  /* ---------- ذكاء الكمبيوتر ---------- */
  function tLand(dh) { const a = C.GRAV / 2, disc = C.JV * C.JV - 4 * a * dh; if (disc < 0) return null; return (C.JV + Math.sqrt(disc)) / (2 * a); }
  function safeLanding(w, r, t) {
    let x = r.x, y = r.y, vy = r.vy; const vx = r.vx || C.BASE, dt = 1 / 40;
    const pp = w.plats.map(p => platPos(p, t));
    for (let i = 0; i < 90; i++) {
      const py = y; vy -= C.GRAV * dt; y += vy * dt; x += vx * dt;
      if (vy <= 0) for (let k = 0; k < w.plats.length; k++) { const a = pp[k]; if (x > a[0] - 2 && x < a[0] + w.plats[k].w + 2 && py >= a[1] - 2 && y <= a[1]) return true; }
      if (y <= 0) return !pitAt(w, x);
    }
    return true;
  }
  function nextObs(w, r) { for (const o of w.obs) if (o.x + o.w > r.x - 12 && !r.passed.has(o.id)) return o; return null; }
  function aiThink(w, r, dt, t) {
    const D = DIFF[w.diff] || DIFF.normal, vx = Math.max(60, C.BASE * r.sm * (r.boost > 0 ? C.BOOSTF : 1)), k = vx / C.BASE, rng = w.rng;
    const onSup = r.ground || r.plat;
    if (r.stun <= 0) {
      const pit = w.pits.find(p => p.x + p.w > r.x - 10 && p.x < r.x + 800);
      if (pit) {
        if (r.ai.pit !== pit.i) { r.ai.pit = pit.i; r.ai.gerr = rng() < D.miss ? (rng() < .5 ? 75 : -60) : (rng() - .5) * 24; r.ai.rescue = rng() < D.rescue; }
        if (onSup) {
          let target = null, th = 0, edge = null; const from = r.plat ? platPos(r.plat, t)[1] : 0;
          if (r.plat) {
            const cp = platPos(r.plat, t); edge = cp[0] + r.plat.w;
            const nxt = w.plats.find(q => q.pit === pit.i && q.bx > r.plat.bx + 1);
            if (nxt) { const a = platPos(nxt, t); target = a[0] + nxt.w * .45; th = a[1]; } else { target = pit.x + pit.w + 45; th = 0; }
          } else if (r.x < pit.x) {
            edge = pit.x;
            const f = w.plats.find(q => q.pit === pit.i);
            if (f) { const a = platPos(f, t); target = a[0] + f.w * .5; th = a[1]; } else { target = pit.x + pit.w + 45; th = 0; }
          }
          if (edge != null) {
            const tl = tLand(th - from);
            if ((tl && target - r.x <= vx * tl + r.ai.gerr) || r.x > edge - 6) jump(w, r);
          }
        } else if (r.jumps < 2 && r.vy < 60 && r.ai.rescue && !safeLanding(w, r, t)) jump(w, r);
      }
      const o = nextObs(w, r);
      if (o) {
        if (r.ai.t !== o.id) {
          r.ai.t = o.id; r.ai.miss = rng() < D.miss;
          r.ai.jd = o.type === 'wall' ? 122 + (rng() * 26 - 13) : o.type === 'spike' ? 55 + (rng() * 22 - 11) : (o.type === 'bar' || o.type === 'laser') ? 70 + rng() * 20 : 70 + (rng() * 30 - 15);
        }
        const d = o.x - (r.x + 13);
        if (!r.ai.miss && d > 0) {
          if (o.type === 'bar' || o.type === 'laser') { if (d < r.ai.jd * k && r.slideT <= .1) slide(w, r); }
          else if (onSup && d < r.ai.jd * k) jump(w, r);
        }
        if (!r.ai.miss && o.type === 'wall' && !onSup && r.jumps === 1 && r.vy < 150 && d > -10) jump(w, r);
      }
    }
    if (r.power) {
      r.ai.pt = (r.ai.pt == null ? .6 + rng() * 1.6 : r.ai.pt) - dt;
      if (r.ai.pt <= 0) {
        let ok = true;
        if (r.power === 'zap') ok = w.runners.some(q => q.x > r.x && q.x < r.x + 1400 && !q.done);
        if (r.power === 'oil') ok = w.runners.some(q => q.x < r.x && q.x > r.x - 450);
        if (ok) { usePower(w, r); r.ai.pt = null; } else r.ai.pt = .5;
      }
    }
    let lead = -1e9;
    for (const q of w.runners) if (q.human && !q.done && !q.frozen && q.x > lead) lead = q.x;
    r.sm = lead > -1e9 ? D.sp + (r.x < lead - 700 ? .07 : r.x > lead + 700 ? -.06 : 0) : D.sp + .05;
  }

  /* ---------- الحالة: حفظ واسترجاع ومزامنة ---------- */
  const rd = (v, p) => { const m = p || 100; return Math.round(v * m) / m; };
  function saveState(r) {
    return {
      x: r.x, y: r.y, vy: r.vy, vx: r.vx, ground: r.ground, plat: r.plat ? r.plat.i : -1, jumps: r.jumps, slideT: r.slideT, stun: r.stun,
      boost: r.boost, shield: r.shield, inv: r.inv, spin: r.spin, fallT: r.fallT, fallPit: r.fallPit ? r.fallPit.i : -1,
      pitFails: Object.assign({}, r.pitFails), done: r.done, time: r.time, dist: r.dist, rank: r.rankAtFinish, coins: r.coins, xjump: r.xjump, magnet: r.magnet, spd: r.spd, airT: r.airT, jbuf: r.jbuf, gotCoin: Array.from(r.gotCoin),
      passed: Array.from(r.passed), taken: Array.from(r.taken), zused: Array.from(r.zused)
    };
  }
  function loadState(w, r, s) {
    r.x = s.x; r.y = s.y; r.vy = s.vy; r.vx = s.vx; r.ground = !!s.ground; r.plat = s.plat >= 0 ? w.plats[s.plat] : null; r.jumps = s.jumps;
    r.slideT = s.slideT; r.stun = s.stun; r.boost = s.boost; r.shield = s.shield; r.inv = s.inv; r.spin = s.spin; r.fallT = s.fallT;
    r.fallPit = s.fallPit >= 0 ? w.pits[s.fallPit] : null; r.pitFails = Object.assign({}, s.pitFails); r.done = !!s.done; r.time = s.time;
    r.dist = s.dist; r.rankAtFinish = s.rank || 0; r.coins = s.coins || 0; r.xjump = s.xjump || 0; r.magnet = s.magnet || 0; r.spd = s.spd != null ? s.spd : C.BASE; r.airT = s.airT || 0; r.jbuf = s.jbuf || 0; r.gotCoin = new Set(s.gotCoin || []); r.passed = new Set(s.passed); r.taken = new Set(s.taken); r.zused = new Set(s.zused);
  }
  /* لقطة مختصرة لكل عدّاء ترسل ٢٠ مرة بالثانية */
  function compact(r) {
    let f = 0;
    if (r.ground) f |= 1; if (r.slideT > 0) f |= 2; if (r.stun > 0) f |= 4; if (r.fallT > 0) f |= 8; if (r.boost > 0) f |= 16;
    if (r.shield > 0) f |= 32; if (r.inv > 0) f |= 64; if (r.done) f |= 128; if (r.frozen) f |= 256; if (r.magnet > 0) f |= 512; if (r.xjump > 0) f |= 1024;
    return [r.idx, rd(r.x), rd(r.y), rd(r.vy), f, r.plat ? r.plat.i : -1, rd(r.spin), rd(r.fallT), POWERS.indexOf(r.power) + 1, rd(r.vx), rd(r.time, 1000), r.rankAtFinish, rd(r.dist), r.coins];
  }
  function standings(w) {
    const fin = w.runners.filter(r => r.done).sort((a, b) => a.time - b.time);
    const rest = w.runners.filter(r => !r.done).sort((a, b) => b.x - a.x);
    return fin.concat(rest);
  }
  return { C, DIFF, POWERS, STAGES, LENGTHS, isOn, MAGNET_R, genTrack, platPos, createWorld, mkRunner, pitAt, jump, slide, usePower, stepRunner, step, aiThink, saveState, loadState, compact, standings };
});

return module.exports; })();

const PORT = process.env.PORT || 3000;
const INDEX = path.join(__dirname, 'index.html');
const MAX_RUNNERS = 8;
const MAX_ROOMS = 500;         // حد أعلى لعدد الغرف بالسيرفر كله
// المواقع المسموح لها تتصل (اختياري): مثال ALLOWED_ORIGINS=https://mygame.infinityfreeapp.com
const ORIGINS = process.env.ALLOWED_ORIGINS ? process.env.ALLOWED_ORIGINS.split(',').map(s => s.trim()).filter(Boolean) : '*';
const COUNTDOWN_MS = 3600;
const LOBBY_DROP_MS = 20000;   // لاعب منقطع في الغرفة ينشال بعد ٢٠ ثانية
const RACE_DROP_MS = 25000;    // لاعب منقطع أثناء السباق يُحسب منسحب بعد ٢٥ ثانية
const ROOM_IDLE_MS = 90000;    // غرفة فاضية تنحذف بعد دقيقة ونص
const REWIND_MAX = 0.45;       // أقصى رجوع بالزمن لتعويض تأخير الشبكة (ثانية)
const LAG = Number(process.env.LAG_MS) || 0;   // للاختبار فقط: يحاكي تأخير شبكة (ذهاب وإياب)
const later = fn => (LAG ? setTimeout(fn, LAG / 2) : fn());

const BUILT = { f1: 'سجاد', f2: 'أحمد', f3: 'هاشم', f4: 'أمجد', f5: 'علي' };
const TOPS = ['tee', 'hoodie', 'jersey', 'jacket', 'thobe', 'suit'];
const HATS = ['none', 'cap', 'capb', 'beanie', 'ghutra', 'shemagh', 'cowboy', 'crown', 'phones'];
const GLASSES = ['none', 'sun', 'round', 'star', 'goggles', 'pixel'];
function cleanOutfit(o) {
  if (!o || typeof o !== 'object') return undefined;
  const hx = v => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : undefined;
  return { top: TOPS.includes(o.top) ? o.top : 'tee', hat: HATS.includes(o.hat) ? o.hat : 'none', glasses: GLASSES.includes(o.glasses) ? o.glasses : 'none', shirt: hx(o.shirt), pants: hx(o.pants), shoes: hx(o.shoes) };
}
const BUILT_IDS = Object.keys(BUILT);

/* ---------- خادم الصفحات (Express) ---------- */
const app = express();
app.disable('x-powered-by');
app.get('/health', (req, res) => res.type('text/plain').send('ok ' + rooms.size));
app.get(['/', '/index.html'], (req, res) => {
  fs.readFile(INDEX, 'utf8', (err, html) => {
    // اللعبة مرفوعة على استضافة ثانية؟ السيرفر يرد بنص بسيط بس
    if (err) { res.type('text/plain; charset=utf-8').send('AL EKWAN Multiplayer Server is running!\nلعبة الإخوان — السيرفر شغال (نسخة السباق الكامل v2)'); return; }
    // لو index.html موجود جنب السيرفر: نعرضه ونعلّم اللعبة إنها على نفس السيرفر
    res.set('cache-control', 'no-cache').type('html').send(html.replace('</head>', '<script>window.EKWAN_SAME_ORIGIN=true</script></head>'));
  });
});
app.use((req, res) => res.status(404).type('text/plain').send('not found'));
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: ORIGINS, methods: ['GET', 'POST'] }, maxHttpBufferSize: 2e5, pingInterval: 4000, pingTimeout: 7000 });

/* ---------- هوية اللاعب ----------
   كل جوال يرسل معرّفه السري (pid) مرة وحدة بـ hello. السيرفر ما ينشر هالمعرّف أبداً،
   ينشر بداله معرّف عام (pub) مشتق منه. كذا ما يقدر أحد ينتحل لاعب ثاني ويتحكم بشخصيته. */
const SECRET = crypto.randomBytes(16);
const PUB = new Map();
function pubOf(pid) {
  if (!pid) return null;
  let v = PUB.get(pid);
  if (!v) { v = crypto.createHmac('sha256', SECRET).update(pid).digest('hex').slice(0, 16); if (PUB.size > 5000) PUB.clear(); PUB.set(pid, v); }
  return v;
}
// حد للطلبات الثقيلة (إنشاء/انضمام) لكل اتصال: يمنع التخمين والإغراق
function allow(sock, key, max, perSec) {
  const now = Date.now(), b = sock.data[key] || (sock.data[key] = { n: max, t: now });
  b.n = Math.min(max, b.n + (now - b.t) / 1000 * perSec); b.t = now;
  if (b.n < 1) return false;
  b.n -= 1; return true;
}

/* ---------- أدوات ---------- */
const rooms = new Map();
const CODE_CH = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function newCode() { let c; do { c = ''; for (let i = 0; i < 5; i++) c += CODE_CH[Math.floor(Math.random() * CODE_CH.length)]; } while (rooms.has(c)); return c; }
const cleanName = n => String(n == null ? '' : n).replace(/[<>&"'`\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 14);
const r3 = v => Math.round(v * 1000) / 1000;
function sanitizeChar(c) {
  if (!c || typeof c !== 'object') return null;
  const id = String(c.id || '');
  if (BUILT[id]) return { id, name: BUILT[id], outfit: cleanOutfit(c.outfit) };
  if (!/^c\d{5,16}$/.test(id)) return null;
  const name = cleanName(c.name) || 'لاعب';
  const color = /^#[0-9a-fA-F]{6}$/.test(c.color || '') ? c.color : '#2f9bff';
  const img = typeof c.img === 'string' && c.img.length < 70000 && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(c.img) ? c.img : null;
  if (!img) return null;
  return { id, name, color, img, outfit: cleanOutfit(c.outfit) };
}

/* ---------- الغرف ---------- */
function makeRoom() {
  const room = {
    code: newCode(), players: [], host: null, state: 'lobby', target: 4, length: 'medium', diff: 'normal', bots: 0, stage: 'random', curStage: null,
    world: null, info: [], hist: new Map(), startAt: 0, last: 0, simTarget: 0, snapAcc: 0, ff: 1, endAt: 0, timer: null,
    results: null, raceNo: 0, emptySince: 0
  };
  rooms.set(room.code, room);
  return room;
}
const humansOf = room => room.players.filter(p => p.conn);
function publicState(room) {
  return {
    code: room.code, host: pubOf(room.host), state: room.state, target: room.target, length: room.length, diff: room.diff, bots: room.bots, stage: room.stage, curStage: room.curStage,
    max: MAX_RUNNERS, raceNo: room.raceNo,
    players: room.players.map(p => ({ pid: pubOf(p.pid), char: p.char, ready: p.ready, conn: p.conn, inRace: p.runnerIdx >= 0 && room.state === 'race' }))
  };
}
const broadcastRoom = room => io.to(room.code).emit('room', publicState(room));
function charTaken(room, id, exceptPid) { return room.players.some(p => p.pid !== exceptPid && p.char && p.char.id === id); }
function firstFreeChar(room) { return BUILT_IDS.find(id => !charTaken(room, id)) || 'f1'; }
function pickHost(room) {
  if (room.players.some(p => p.pid === room.host && p.conn)) return;
  const h = room.players.find(p => p.conn) || room.players[0];
  room.host = h ? h.pid : null;
}

function addPlayer(room, sock, wantChar) {
  const pid = sock.data.pid;
  let p = room.players.find(q => q.pid === pid);
  if (!p) {
    if (room.players.length + room.bots >= MAX_RUNNERS) {
      if (room.bots > 0) room.bots--;
      else { sock.emit('err', { msg: 'الغرفة ممتلئة (٨ لاعبين)' }); return false; }
    }
    p = { pid, sid: sock.id, char: null, ready: false, conn: true, dcAt: 0, lastSeq: 0, runnerIdx: -1, bucket: 20, bucketT: Date.now() };
    room.players.push(p);
    let c = sanitizeChar(wantChar);
    if (!c || charTaken(room, c.id, pid)) { const id = firstFreeChar(room); c = { id, name: BUILT[id] }; }
    p.char = c;
  }
  p.sid = sock.id; p.conn = true; p.dcAt = 0;
  sock.join(room.code); sock.data.room = room.code;
  if (!room.host) room.host = pid;
  pickHost(room);
  room.emptySince = 0;
  sock.emit('joined', { code: room.code });
  broadcastRoom(room);
  if (room.state === 'race' && room.world) sendRace(room, sock, p);
  else if (room.state === 'results' && room.results) sock.emit('results', { list: room.results, raceNo: room.raceNo, info: room.info });
  return true;
}
function leaveRoom(sock) {
  const room = rooms.get(sock.data.room);
  sock.data.room = null;
  if (!room) return;
  sock.leave(room.code);
  const p = room.players.find(q => q.pid === sock.data.pid);
  if (p) {
    if (room.state === 'race' && room.world && p.runnerIdx >= 0) { const r = room.world.runners[p.runnerIdx]; r.frozen = true; r.left = true; }
    room.players = room.players.filter(q => q !== p);
  }
  pickHost(room);
  broadcastRoom(room);
}

/* ---------- بدء السباق ---------- */
function startRace(room) {
  if (room.timer) clearInterval(room.timer);
  const racers = room.players.filter(p => p.conn && p.char);
  if (!racers.length) return;
  room.raceNo++;
  const track = E.genTrack(room.length, room.stage === 'random' ? null : room.stage);
  room.curStage = track.stage;
  const w = E.createWorld(track, { authority: true, diff: room.diff, ev: (type, r, d) => onWorldEv(room, type, r, d) });
  room.players.forEach(p => { p.runnerIdx = -1; p.lastSeq = 0; });
  racers.forEach(p => {
    const r = E.mkRunner(p.char, true, p.pid, w.runners.length);
    r.netPid = p.pid; p.runnerIdx = r.idx; w.runners.push(r);
  });
  const used = new Set(racers.map(p => p.char.id));
  const free = BUILT_IDS.filter(id => !used.has(id)).sort(() => Math.random() - .5);
  const nb = Math.min(room.bots, MAX_RUNNERS - w.runners.length, free.length);
  for (let i = 0; i < nb; i++) {
    const id = free[i % Math.max(1, free.length)] || 'd1';
    const r = E.mkRunner({ id, name: BUILT[id] }, false, null, w.runners.length);
    r.sm = E.DIFF[room.diff].sp; w.runners.push(r);
  }
  room.world = w;
  room.info = w.runners.map(r => ({ idx: r.idx, pid: pubOf(r.netPid), human: r.human, char: r.c }));
  room.hist = new Map(w.runners.filter(r => r.human).map(r => [r.idx, []]));
  room.startAt = Date.now() + COUNTDOWN_MS;
  room.last = room.startAt; room.simTarget = 0; room.snapAcc = 0; room.ff = 1; room.endAt = 0; room.results = null;
  room.state = 'race';
  room.players.forEach(p => { p.ready = false; });
  for (const p of room.players) { const s = p.conn && io.sockets.sockets.get(p.sid); if (s) sendRace(room, s, p); }
  broadcastRoom(room);
  room.timer = setInterval(() => tickRoom(room), 1000 / 60);
}
function sendRace(room, sock, p) {
  const w = room.world;
  const r = p && p.runnerIdx >= 0 ? w.runners[p.runnerIdx] : null;
  if (r && r.frozen && !r.left) r.frozen = false;
  sock.emit('race', {
    raceNo: room.raceNo, startAt: room.startAt, serverNow: Date.now(), diff: room.diff,
    track: { L: w.L, stage: w.stage, coins: w.coins, obs: w.obs, pits: w.pits, plats: w.plats.map(q => ({ i: q.i, pit: q.pit, bx: q.bx, by: q.by, w: q.w, axis: q.axis, amp: q.amp, spd: q.spd, ph: q.ph })), zones: w.zones, boxes: w.boxes },
    runners: room.info, you: r ? r.idx : -1, t: w.t,
    me: r ? E.saveState(r) : null, ack: p ? p.lastSeq : 0,
    snap: w.runners.map(E.compact), traps: w.traps
  });
}

/* ---------- حلقة السيرفر ---------- */
function tickRoom(room) {
  const w = room.world; if (!w) return;
  const now = Date.now();
  if (now < room.startAt) return;
  const dtReal = Math.min(.25, (now - room.last) / 1000); room.last = now;
  room.simTarget += dtReal * room.ff;
  let n = 0;
  while (w.t + E.C.STEP <= room.simTarget + 1e-9 && n < 60) { stepWorld(room); n++; }
  if (n >= 60) room.simTarget = w.t;
  // انقطاع أثناء السباق
  for (const p of room.players) {
    if (!p.conn && p.runnerIdx >= 0 && now - p.dcAt > RACE_DROP_MS) { const r = w.runners[p.runnerIdx]; r.frozen = true; r.left = true; }
  }
  // نهاية السباق
  const active = w.runners.filter(r => r.human && !r.frozen);
  const allDone = w.runners.every(r => r.done || r.frozen);
  if (active.length && active.every(r => r.done) && !allDone) room.ff = 3;
  if (!room.endAt && (allDone || w.t > 300 || (!active.length && w.t > 2))) room.endAt = now + (allDone ? 2200 : 600);
  room.snapAcc += dtReal;
  if (room.snapAcc >= .05) { room.snapAcc = 0; sendSnap(room); }
  if (room.endAt && now >= room.endAt) finishRace(room);
}
function stepWorld(room) {
  const w = room.world, S = E.C.STEP;
  w.t += S;
  for (const r of w.runners) {
    E.stepRunner(w, r, S, w.t);
    const h = room.hist.get(r.idx);
    if (h) { h.push({ t: w.t, s: E.saveState(r) }); if (h.length > 64) h.shift(); }
  }
}
function sendSnap(room) {
  const w = room.world, comp = w.runners.map(E.compact), t = r3(w.t);
  for (const p of room.players) {
    if (!p.conn) continue;
    const s = io.sockets.sockets.get(p.sid); if (!s) continue;
    const r = p.runnerIdx >= 0 ? w.runners[p.runnerIdx] : null;
    const msg = { t, r: comp, me: r ? E.saveState(r) : null, ack: p.lastSeq, ff: room.ff };
    later(() => s.volatile.emit('snap', msg));
  }
}
function onWorldEv(room, type, r, d) {
  if (type === 'land') return;
  // الكمبيوتر يستفز أحياناً
  if (type === 'finish' && !r.human && d.rank === 1 && Math.random() < .7) setTimeout(() => io.to(room.code).emit('ev', ['emote', r.idx, { e: 5 }]), 400);
  if (type === 'hit' && r.human && Math.random() < .35 && room.world) {
    const b = room.world.runners.find(q => !q.human && !q.done && Math.abs(q.x - r.x) < 320);
    if (b) setTimeout(() => io.to(room.code).emit('ev', ['emote', b.idx, { e: Math.random() < .6 ? 0 : 3 }]), 250);
  }
  const msg = [type, r.idx, JSON.parse(JSON.stringify(d))];
  later(() => io.to(room.code).emit('ev', msg));
}
function finishRace(room) {
  clearInterval(room.timer); room.timer = null;
  const w = room.world;
  const st = E.standings(w);
  room.results = st.map((r, i) => ({ idx: r.idx, rank: i + 1, done: r.done, time: r.done ? r3(r.time) : null, dc: !!r.frozen, human: r.human, pid: pubOf(r.netPid), coins: r.coins }));
  room.state = 'results';
  room.players = room.players.filter(p => p.conn || Date.now() - p.dcAt < LOBBY_DROP_MS);
  io.to(room.code).emit('results', { list: room.results, raceNo: room.raceNo, info: room.info });
  pickHost(room);
  broadcastRoom(room);
}

/* ---------- الأوامر: قفز وانزلاق مع تعويض التأخير ---------- */
function act(w, r, a) { return a === 'jump' ? E.jump(w, r) : E.slide(w, r); }
function rewindApply(room, r, a, tc) {
  const w = room.world, S = E.C.STEP, h = room.hist.get(r.idx) || [];
  if (tc >= w.t - 1e-9 || !h.length) { act(w, r, a); if (h.length) h[h.length - 1].s = E.saveState(r); return; }
  let i = h.length - 1;
  while (i >= 0 && h[i].t > tc + 1e-9) i--;
  if (i < 0) { act(w, r, a); return; }
  const tEnd = w.t;
  E.loadState(w, r, h[i].s);
  h.length = i + 1;
  const ok = act(w, r, a);
  h[i].s = E.saveState(r);
  let tt = h[i].t;
  w.mute = true;
  try {
    while (tt + S <= tEnd + 1e-9) { tt += S; E.stepRunner(w, r, S, tt); h.push({ t: tt, s: E.saveState(r) }); }
  } finally { w.mute = false; }
  if (h.length > 64) h.splice(0, h.length - 64);
  return ok;
}
function handleInput(sock, m) {
  const room = rooms.get(sock.data.room);
  if (!room || room.state !== 'race' || !room.world || !m || typeof m !== 'object') return;
  const p = room.players.find(q => q.pid === sock.data.pid);
  if (!p || p.runnerIdx < 0) return;
  const now = Date.now();
  p.bucket = Math.min(20, p.bucket + (now - p.bucketT) / 1000 * 15); p.bucketT = now;
  if (p.bucket < 1) return;
  p.bucket -= 1;
  const seq = m.s | 0;
  if (seq <= p.lastSeq) return;
  p.lastSeq = seq;
  if (now < room.startAt) return;
  const w = room.world, r = w.runners[p.runnerIdx];
  if (r.frozen) return;
  if (m.a === 'power') { E.usePower(w, r); return; }
  if (m.a !== 'jump' && m.a !== 'slide') return;
  let tc = Number(m.t);
  if (!isFinite(tc)) tc = w.t;
  tc = Math.round(tc * 120) / 120;
  if (tc > w.t) tc = w.t;
  if (tc < w.t - REWIND_MAX) tc = w.t;
  rewindApply(room, r, m.a, tc);
}

/* ---------- الاتصالات ---------- */
io.on('connection', sock => {
  sock.data.pid = null; sock.data.room = null;
  sock.on('ping2', m => later(() => { const sNow = Date.now(); later(() => sock.emit('pong2', { c: m && m.c, s: sNow })); }));
  sock.on('hello', m => {
    const pid = m && typeof m.pid === 'string' && /^[a-zA-Z0-9]{8,32}$/.test(m.pid) ? m.pid : null;
    if (!pid) { sock.emit('err', { msg: 'معرّف غير صالح' }); return; }
    sock.data.pid = pid;
    sock.emit('hi', { serverNow: Date.now(), pub: pubOf(pid) });
    const code = m.room ? String(m.room).toUpperCase() : null;
    const room = code && rooms.get(code);
    if (room && room.players.some(p => p.pid === pid)) addPlayer(room, sock);
  });
  const needPid = () => { if (!sock.data.pid) { sock.emit('err', { msg: 'أعد الاتصال' }); return false; } return true; };
  sock.on('create', m => {
    if (!needPid()) return;
    if (!allow(sock, 'bC', 3, .3)) { sock.emit('err', { msg: 'شوي شوي… جرّب بعد ثواني' }); return; }
    if (rooms.size >= MAX_ROOMS) { sock.emit('err', { msg: 'السيرفر مزحوم، جرّب بعد شوي' }); return; }
    leaveRoom(sock);
    const room = makeRoom();
    room.host = sock.data.pid;
    addPlayer(room, sock, m && m.char);
  });
  sock.on('join', m => {
    if (!needPid()) return;
    if (!allow(sock, 'bJ', 6, .5)) { sock.emit('err', { msg: 'شوي شوي… جرّب بعد ثواني' }); return; }
    const code = String((m && m.code) || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const room = rooms.get(code);
    if (!room) { sock.emit('err', { msg: 'ما لقينا غرفة بهالكود' }); return; }
    if (sock.data.room !== code) leaveRoom(sock);
    addPlayer(room, sock, m && m.char);
  });
  const myRoom = () => { const room = rooms.get(sock.data.room); const p = room && room.players.find(q => q.pid === sock.data.pid); return p ? [room, p] : [null, null]; };
  sock.on('char', m => {
    const [room, p] = myRoom(); if (!room || room.state === 'race') return;
    const c = sanitizeChar(m && m.char);
    if (!c) { sock.emit('err', { msg: 'شخصية غير صالحة' }); return; }
    if (charTaken(room, c.id, p.pid)) { sock.emit('err', { msg: 'الشخصية مأخوذة' }); return; }
    p.char = c; broadcastRoom(room);
  });
  sock.on('ready', m => {
    const [room, p] = myRoom(); if (!room || room.state === 'race') return;
    p.ready = !!(m && m.v); broadcastRoom(room); checkAuto(room);
  });
  sock.on('host', m => {
    const [room, p] = myRoom(); if (!room || room.host !== p.pid || room.state === 'race' || !m) return;
    if (m.target != null) room.target = Math.max(2, Math.min(MAX_RUNNERS, m.target | 0));
    if (m.length && E.LENGTHS[m.length]) room.length = m.length;
    if (m.diff && E.DIFF[m.diff]) room.diff = m.diff;
    if (m.stage && (m.stage === 'random' || E.STAGES.includes(m.stage))) room.stage = m.stage;
    if (m.bots != null) room.bots = Math.max(0, Math.min(MAX_RUNNERS - room.players.length, m.bots | 0));
    broadcastRoom(room); checkAuto(room);
  });
  sock.on('start', () => {
    const [room, p] = myRoom(); if (!room || room.host !== p.pid || room.state === 'race') return;
    if (humansOf(room).length + room.bots < 2) { sock.emit('err', { msg: 'تحتاج لاعب ثاني أو كمبيوتر على الأقل' }); return; }
    startRace(room);
  });
  sock.on('rematch', () => {
    const [room, p] = myRoom(); if (!room || room.host !== p.pid || room.state !== 'results') return;
    startRace(room);
  });
  sock.on('lobby', () => {
    const [room, p] = myRoom(); if (!room || room.host !== p.pid || room.state !== 'results') return;
    room.state = 'lobby'; room.players.forEach(q => { q.ready = false; q.runnerIdx = -1; }); broadcastRoom(room);
  });
  sock.on('leave', () => leaveRoom(sock));
  sock.on('in', m => later(() => handleInput(sock, m)));
  sock.on('emote', m => {
    const room = rooms.get(sock.data.room);
    if (!room || room.state !== 'race' || !room.world) return;
    const p = room.players.find(q => q.pid === sock.data.pid);
    const e = m && Number.isInteger(m.e) ? m.e : -1;
    if (!p || p.runnerIdx < 0 || e < 0 || e > 5) return;
    const now = Date.now(); if (now - (p.emoteAt || 0) < 1000) return;
    p.emoteAt = now;
    later(() => io.to(room.code).emit('ev', ['emote', p.runnerIdx, { e }]));
  });
  sock.on('disconnect', () => {
    const room = rooms.get(sock.data.room); if (!room) return;
    const p = room.players.find(q => q.pid === sock.data.pid);
    if (!p || p.sid !== sock.id) return;
    p.conn = false; p.dcAt = Date.now(); p.ready = false;
    if (room.state === 'race' && room.world && p.runnerIdx >= 0) room.world.runners[p.runnerIdx].frozen = true;
    pickHost(room); broadcastRoom(room);
  });
});
function checkAuto(room) {
  if (room.state !== 'lobby') return;
  const hs = humansOf(room);
  if (hs.length >= room.target && hs.every(p => p.ready && p.char)) startRace(room);
}

/* ---------- تنظيف الغرف ---------- */
setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    if (room.state !== 'race') {
      const before = room.players.length;
      room.players = room.players.filter(p => p.conn || now - p.dcAt < LOBBY_DROP_MS);
      if (room.players.length !== before) { pickHost(room); broadcastRoom(room); }
    }
    if (!room.players.some(p => p.conn)) {
      if (!room.emptySince) room.emptySince = now;
      if (now - room.emptySince > ROOM_IDLE_MS) { if (room.timer) clearInterval(room.timer); rooms.delete(room.code); }
    } else room.emptySince = 0;
  }
}, 1000);

server.listen(PORT, '0.0.0.0', () => console.log(`لعبة الإخوان أونلاين شغالة على المنفذ ${PORT}`));

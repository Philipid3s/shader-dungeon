// All input in one place: keyboard + mouse (pointer lock), touch (virtual stick
// on the left half, look-drag on the right half, RUN and TORCH buttons) and
// gamepads (left stick move, right stick look, A/RT run, Y/X torch, Start/A to
// begin). poll() merges them into one per-frame command.

const DEAD = 0.18;                       // gamepad stick dead zone
const dz = (v) => (Math.abs(v) < DEAD ? 0 : (v - Math.sign(v) * DEAD) / (1 - DEAD));

export function createInput(canvas, { onStart, isPlaying }) {
  const keys = new Set();
  let lookX = 0, lookY = 0, torchPress = false, startPress = false, musicPress = false;

  // --- keyboard + mouse ---------------------------------------------------
  addEventListener('keydown', (e) => {
    keys.add(e.code);
    if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
    if (e.code === 'KeyF' && !e.repeat) torchPress = true;
    if (e.code === 'KeyM' && !e.repeat) musicPress = true;
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());
  addEventListener('mousemove', (e) => {
    if (document.pointerLockElement !== canvas) return;
    lookX += e.movementX * 0.0025; lookY += e.movementY * 0.0025;
  });

  // --- touch ----------------------------------------------------------------
  // Built on the first touch, so desktop pages never show it.
  const stick = { id: null, x0: 0, y0: 0, x: 0, y: 0 }, look = { id: null, x: 0, y: 0 };
  let touchUi = null, runToggle = false;
  function buildTouchUi() {
    const css = document.createElement('style');
    css.textContent = `#touch{position:fixed;inset:0;touch-action:none;user-select:none;-webkit-user-select:none}
#touch .b{position:fixed;right:18px;width:64px;height:64px;border-radius:50%;border:2px solid #806a4a;background:rgba(0,0,0,.45);
color:#e8d9b8;font:600 12px ui-monospace,monospace;display:flex;align-items:center;justify-content:center}
#touch .on{background:rgba(255,179,92,.45)}
#stick,#knob{position:fixed;border-radius:50%;pointer-events:none;display:none}
#stick{width:110px;height:110px;margin:-55px;border:2px solid rgba(232,217,184,.4)}
#knob{width:46px;height:46px;margin:-23px;background:rgba(232,217,184,.45)}`;
    document.head.appendChild(css);
    touchUi = document.createElement('div');
    touchUi.id = 'touch';
    touchUi.innerHTML = '<div id="stick"></div><div id="knob"></div><div class="b" id="bRun" style="bottom:110px">RUN</div><div class="b" id="bTorch" style="bottom:30px">TORCH</div>';
    document.body.insertBefore(touchUi, document.getElementById('gate'));
    const $ = (id) => touchUi.querySelector('#' + id);
    $('bRun').addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); runToggle = !runToggle; $('bRun').classList.toggle('on', runToggle); });
    $('bTorch').addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); torchPress = true; });
    const show = (on) => { for (const id of ['stick', 'knob']) $(id).style.display = on ? 'block' : 'none'; };
    const place = (el, x, y) => { el.style.left = x + 'px'; el.style.top = y + 'px'; };
    touchUi.addEventListener('touchstart', (e) => {
      e.preventDefault();
      for (const t of e.changedTouches) {
        if (t.clientX < innerWidth / 2 && stick.id === null) {
          Object.assign(stick, { id: t.identifier, x0: t.clientX, y0: t.clientY, x: t.clientX, y: t.clientY });
          show(true); place($('stick'), t.clientX, t.clientY); place($('knob'), t.clientX, t.clientY);
        } else if (look.id === null) Object.assign(look, { id: t.identifier, x: t.clientX, y: t.clientY });
      }
    }, { passive: false });
    touchUi.addEventListener('touchmove', (e) => {
      e.preventDefault();
      for (const t of e.changedTouches) {
        if (t.identifier === stick.id) {
          stick.x = t.clientX; stick.y = t.clientY;
          const dx = stick.x - stick.x0, dy = stick.y - stick.y0, l = Math.hypot(dx, dy), m = Math.min(l, 55) / (l || 1);
          place($('knob'), stick.x0 + dx * m, stick.y0 + dy * m);
        } else if (t.identifier === look.id) {
          lookX += (t.clientX - look.x) * 0.006; lookY += (t.clientY - look.y) * 0.006;
          look.x = t.clientX; look.y = t.clientY;
        }
      }
    }, { passive: false });
    const end = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === stick.id) { stick.id = null; show(false); }
        if (t.identifier === look.id) look.id = null;
      }
    };
    touchUi.addEventListener('touchend', end);
    touchUi.addEventListener('touchcancel', end);
  }
  addEventListener('touchstart', () => { if (!touchUi) buildTouchUi(); }, { capture: true, passive: true });

  // --- gamepad ----------------------------------------------------------------
  let padPrev = [];
  function readPad() {
    const pads = (navigator.getGamepads ? navigator.getGamepads() : []) || [];
    const pad = [...pads].find((p) => p && p.connected);
    if (!pad) return null;
    const b = (i) => !!(pad.buttons[i] && (pad.buttons[i].pressed || pad.buttons[i].value > 0.5));
    const pressed = (i) => b(i) && !padPrev[i];
    const out = {
      fwd: -dz(pad.axes[1] || 0), side: dz(pad.axes[0] || 0),
      lookX: dz(pad.axes[2] || 0), lookY: dz(pad.axes[3] || 0),
      run: b(0) || b(7) || b(10), torch: pressed(3) || pressed(2), start: pressed(9) || pressed(0),
    };
    padPrev = pad.buttons.map((_, i) => b(i));
    return out;
  }

  // --- merged command for this frame -----------------------------------------
  return {
    keys,
    poll(dt) {
      const k = (c) => keys.has(c);
      let fwd = (k('KeyW') || k('ArrowUp') ? 1 : 0) - (k('KeyS') || k('ArrowDown') ? 1 : 0);
      let side = (k('KeyD') ? 1 : 0) - (k('KeyA') ? 1 : 0);
      let turn = (k('ArrowRight') ? 1 : 0) - (k('ArrowLeft') ? 1 : 0);
      let run = k('ShiftLeft') || k('ShiftRight') || runToggle;
      if (stick.id !== null) {
        const dx = (stick.x - stick.x0) / 55, dy = (stick.y - stick.y0) / 55;
        side += Math.max(-1, Math.min(1, dx)); fwd -= Math.max(-1, Math.min(1, dy));
      }
      const pad = readPad();
      if (pad) {
        fwd += pad.fwd; side += pad.side; run = run || pad.run;
        lookX += pad.lookX * 2.6 * dt; lookY += pad.lookY * 1.8 * dt;
        if (pad.torch) torchPress = true;
        if (pad.start && !isPlaying()) startPress = true;
      }
      const cmd = { fwd: Math.max(-1, Math.min(1, fwd)), side: Math.max(-1, Math.min(1, side)), turn, run, lookX, lookY, torch: torchPress, music: musicPress };
      lookX = lookY = 0; torchPress = musicPress = false;
      if (startPress) { startPress = false; onStart(); }
      return cmd;
    },
    clear() { keys.clear(); },
  };
}

// The GTK "jiggle", in the shell: an underdamped wobble that goes on top of a
// scale animation instead of replacing it. Nothing moves: the actor keeps the
// place the shell gave it and only its two scale axes breathe a little.
//
// The axes move by DIFFERENT amounts on purpose. A uniform overshoot reads as a
// camera zoom; a cross-axis difference of a percent or so reads as jelly, which
// is what the patched GTK buttons do on release.
const TAU = Math.PI * 2;
const SUB_STEP_S = 0.002;
const MAX_STEP_S = 0.1;
const SETTLE_POSITION = 0.0004;
const SETTLE_VELOCITY = 0.01;
/**
 * Two damped oscillators around 0, kicked once at `kick()`. `update()` returns
 * their current values as [x, y]: apply them as scale (1 + x, 1 - y).
 */
export class Jiggle {
    amp;
    cross;
    response;
    damping;
    _x = 0;
    _vx = 0;
    _y = 0;
    _vy = 0;
    _settled = true;
    constructor(amp = 0.014, cross = 0.55, response = 0.32, damping = 0.34) {
        this.amp = amp;
        this.cross = cross;
        this.response = response;
        this.damping = damping;
    }
    get settled() {
        return this._settled;
    }
    // A kick of amp * omegaD would peak at amp * e^(-alpha * tPeak), because the
    // damping eats it before the first crest. Dividing that decay out makes
    // `amp` the height you actually see.
    kick(amp = this.amp) {
        if (!(amp > 0))
            return;
        const omegaD = this._omegaD();
        const omega = TAU / Math.max(0.08, this.response);
        const alpha = Math.min(0.98, Math.max(0.02, this.damping)) * omega;
        const tPeak = Math.atan2(omegaD, alpha) / omegaD;
        const v = amp * omegaD * Math.exp(alpha * tPeak);
        this._x = 0;
        this._y = 0;
        this._vx = v;
        this._vy = -v * this.cross;
        this._settled = false;
    }
    reset() {
        this._x = this._y = this._vx = this._vy = 0;
        this._settled = true;
    }
    _omegaD() {
        const omega = TAU / Math.max(0.08, this.response);
        const zeta = Math.min(0.98, Math.max(0.02, this.damping));
        return omega * Math.sqrt(Math.max(0.05, 1 - zeta * zeta));
    }
    /** @returns {[number, number]} the wobble of the two axes, 0 when at rest. */
    update(elapsedMs) {
        if (this._settled)
            return [0, 0];
        let remaining = Math.min(Math.max(0, elapsedMs) / 1000, MAX_STEP_S);
        const omega = TAU / Math.max(0.08, this.response);
        const zeta = Math.min(0.98, Math.max(0.02, this.damping));
        const alpha = zeta * omega;
        const omegaD = omega * Math.sqrt(Math.max(0.05, 1 - zeta * zeta));
        const omega2 = omega * omega;
        while (remaining > 1e-6) {
            const h = Math.min(remaining, SUB_STEP_S);
            remaining -= h;
            const exp = Math.exp(-alpha * h);
            const cos = Math.cos(omegaD * h);
            const sin = Math.sin(omegaD * h);
            const x0 = this._x;
            const vx0 = this._vx;
            this._x = exp * (x0 * cos + ((vx0 + alpha * x0) / omegaD) * sin);
            this._vx = exp * (vx0 * cos - ((alpha * vx0 + omega2 * x0) / omegaD) * sin);
            const y0 = this._y;
            const vy0 = this._vy;
            this._y = exp * (y0 * cos + ((vy0 + alpha * y0) / omegaD) * sin);
            this._vy = exp * (vy0 * cos - ((alpha * vy0 + omega2 * y0) / omegaD) * sin);
        }
        if (!Number.isFinite(this._x) || !Number.isFinite(this._y)) {
            this.reset();
            return [0, 0];
        }
        if (Math.abs(this._x) < SETTLE_POSITION && Math.abs(this._vx) < SETTLE_VELOCITY &&
            Math.abs(this._y) < SETTLE_POSITION && Math.abs(this._vy) < SETTLE_VELOCITY) {
            this.reset();
            return [0, 0];
        }
        return [this._x, this._y];
    }
}

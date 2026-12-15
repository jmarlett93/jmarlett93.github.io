import { STROKE_SECONDS, VIEW_HEIGHT, type SwimInput } from './dive-model';

const HOLD_MS = 350;
const DOUBLE_TAP_MS = 330;
const TAP_SLOP_PX = 36;

type Touch = { x: number; y: number; at: number; input: SwimInput };

export class SwimGestures {
  private press?: Touch & { id: number };
  private pulse?: Touch;

  start(id: number, x: number, y: number, height: number, at: number): void {
    const distance = Math.hypot(x, y);
    // The camera tracks the hips at screen center. Include the fins (~1.2 m)
    // and keep a finger-sized target even on a small screen.
    const center = distance <= Math.max(24, (1.2 * height) / VIEW_HEIGHT);
    this.press = {
      id,
      x,
      y,
      at,
      input: {
        lateral: center ? 0 : x / distance,
        forward: center ? 0 : -y / distance, // DOM up is negative Y.
        vertical: -1,
      },
    };
  }

  end(id: number, at: number, cancelled: boolean): void {
    const press = this.press;
    if (!press || press.id !== id) return;
    this.press = undefined;
    if (cancelled || at - press.at >= HOLD_MS) {
      this.pulse = undefined;
      return;
    }
    // Start level travel immediately. A nearby second tap upgrades it to a rise.
    const last = this.pulse;
    const double =
      last?.input.vertical === 0 &&
      press.at - last.at <= DOUBLE_TAP_MS &&
      Math.hypot(press.x - last.x, press.y - last.y) <= TAP_SLOP_PX;
    this.pulse = { ...press, at, input: { ...press.input, vertical: double ? 1 : 0 } };
  }

  read(now: number): SwimInput | undefined {
    if (this.press && now - this.press.at >= HOLD_MS) return this.press.input;
    if (this.pulse && now - this.pulse.at < STROKE_SECONDS * 1000) return this.pulse.input;
    return undefined;
  }

  clear(): void {
    this.press = this.pulse = undefined;
  }
}

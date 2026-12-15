import {
  Component,
  DestroyRef,
  ElementRef,
  NgZone,
  afterNextRender,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { SwimGestures } from './dive-gestures';
import { DEPTH_LIMIT, type JellyCard, type SwimInput } from './dive-model';
import { DiveScene } from './dive-scene';
import { isLocalDevHost } from '../debug-log';

@Component({
  selector: 'app-deep-diver',
  templateUrl: './deep-diver.html',
  styleUrl: './deep-diver.css',
  host: {
    '(keydown)': 'onKeyDown($event)',
    '(window:blur)': 'clearInput()',
    '(focusout)': 'onBlur($event)',
    '(keyup)': 'onKeyUp($event)',
  },
})
export class DeepDiver {
  private readonly zone = inject(NgZone);
  private readonly destroyRef = inject(DestroyRef);
  private readonly canvas = viewChild<ElementRef<HTMLCanvasElement>>('view');
  private readonly stage = viewChild<ElementRef<HTMLElement>>('stage');

  readonly depthText = signal('8.0');
  readonly depthAnnounce = signal('8 meters');
  readonly depthPct = signal(20);
  readonly card = signal<JellyCard | null>(null);
  readonly stung = signal(false);
  readonly lost = signal(false);

  private readonly swim: SwimInput = { vertical: 0, lateral: 0, forward: 0 };
  private readonly gestures = new SwimGestures();
  private readonly held = new Set<string>();
  private scene: DiveScene | null = null;
  private frameId = 0;
  private last = 0;
  private visible = true;
  private uiAt = 0;

  constructor() {
    afterNextRender(() => this.mount());
    this.destroyRef.onDestroy(() => this.teardown());
  }

  hold(event: PointerEvent, key: string): void {
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    this.held.add(key);
    this.sync();
  }

  release(event: PointerEvent, key: string): void {
    if ((event.currentTarget as HTMLElement).hasPointerCapture(event.pointerId)) {
      (event.currentTarget as HTMLElement).releasePointerCapture(event.pointerId);
    }
    this.held.delete(key);
    this.sync();
  }

  onPointerDown(event: PointerEvent): void {
    if (!event.isPrimary || event.button !== 0 || this.held.size) return;
    const stage = event.currentTarget as HTMLElement;
    stage.focus({ preventScroll: true });
    stage.setPointerCapture(event.pointerId);
    const { left, top, width, height } = stage.getBoundingClientRect();
    // Queued touch events can already be hundreds of milliseconds old on slow GPUs.
    this.gestures.start(
      event.pointerId,
      event.clientX - left - width / 2,
      event.clientY - top - height / 2,
      height,
      performance.now(),
    );
  }

  onPointerEnd(event: PointerEvent): void {
    this.gestures.end(event.pointerId, performance.now(), event.type !== 'pointerup');
  }

  buttonKey(event: Event, key: string): void {
    event.preventDefault();
    if (event.type === 'keydown') this.held.add(key);
    else this.held.delete(key);
    this.sync();
  }

  onBlur(event: FocusEvent): void {
    if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null))
      this.clearInput();
  }

  onKeyDown(event: KeyboardEvent): void {
    const key = event.key.toLowerCase();
    if (!this.isSwimKey(key)) return;
    event.preventDefault();
    this.held.add(key);
    this.sync();
  }

  onKeyUp(event: KeyboardEvent): void {
    const key = event.key.toLowerCase();
    if (!this.isSwimKey(key)) return;
    this.held.delete(key);
    this.sync();
  }

  private mount(): void {
    const canvas = this.canvas()?.nativeElement;
    const stage = this.stage()?.nativeElement;
    if (!canvas || !stage) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    try {
      this.scene = new DiveScene(canvas, reduce);
    } catch (error) {
      console.error(error);
      this.lost.set(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      this.visible = entry?.isIntersecting ?? true;
      if (!this.visible) this.clearInput();
    });
    observer.observe(stage);
    this.destroyRef.onDestroy(() => observer.disconnect());
    this.zone.runOutsideAngular(() => {
      this.last = performance.now();
      const loop = (now: number) => {
        this.frameId = requestAnimationFrame(loop);
        if (!this.visible || !this.scene) return;
        const dt = Math.min(0.1, (now - this.last) / 1000);
        this.last = now;
        this.scene.frame(this.gestures.read(now) ?? this.swim, dt);
        if (isLocalDevHost()) {
          (window as Window & { __diveFrames?: number }).__diveFrames = this.scene.frames.n;
        }
        if (now - this.uiAt > 100) {
          this.uiAt = now;
          this.zone.run(() => this.publish());
        }
      };
      this.frameId = requestAnimationFrame(loop);
    });
  }

  private publish(): void {
    if (!this.scene) return;
    const hud = this.scene.hud();
    const text = hud.depthM.toFixed(1);
    if (text !== this.depthText()) this.depthText.set(text);
    const announced = `${Math.round(hud.depthM)} meters`;
    if (announced !== this.depthAnnounce()) this.depthAnnounce.set(announced);
    this.depthPct.set((hud.depthM / DEPTH_LIMIT) * 100);
    if (this.card()?.id !== hud.card?.id) this.card.set(hud.card);
    if (hud.stung !== this.stung()) this.stung.set(hud.stung);
  }

  readonly controls = [
    { key: 'arrowleft', label: '← A', name: 'Swim left (A)' },
    { key: 'arrowup', label: '↑', name: 'Swim up the screen' },
    { key: 'arrowdown', label: '↓', name: 'Swim down the screen' },
    { key: 'arrowright', label: 'D →', name: 'Swim right (D)' },
    { key: 'w', label: 'W · Rise', name: 'Rise (W)' },
    { key: 's', label: 'S · Dive', name: 'Dive (S)' },
  ];

  clearInput(): void {
    this.held.clear();
    this.sync();
  }

  private sync(): void {
    this.gestures.clear();
    const pressed = (key: string) => Number(this.held.has(key));
    this.swim.vertical = pressed('w') - pressed('s');
    this.swim.forward = pressed('arrowup') - pressed('arrowdown');
    this.swim.lateral =
      Math.max(pressed('d'), pressed('arrowright')) - Math.max(pressed('a'), pressed('arrowleft'));
  }

  private isSwimKey(key: string): boolean {
    return key === 'a' || key === 'd' || this.controls.some((control) => control.key === key);
  }

  private teardown(): void {
    cancelAnimationFrame(this.frameId);
    this.scene?.dispose();
    this.scene = null;
  }
}

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sfx } from '../../audio/sfx';
import { ALL_ENEMIES } from '../../data/enemies';
import {
  computePlayerLoadout,
  createBloodShrineChoice,
  createCombatState,
  createCompanionSystem,
  createEliteAmbushChoice,
  createEmptyGrid,
  createStandardRoadChoice,
  createWanderingTinkerChoice,
} from '../../engine';
import { CombatCanvasRenderer, emitRoadForkPayoff } from '../../renderer/combatCanvas';
import * as particlesModule from '../../renderer/combat/particles';
import { createInitialGameState, useGameStore } from '../../store/gameStore';
import { getRoadForkChoiceDisplayMeta } from '../RoadForkBar';

describe('RoadForkBar 48x48 Vignette Cards, Store Audio Routing & Canvas Selection Payoffs', () => {
  beforeEach(() => {
    useGameStore.setState(createInitialGameState());
  });

  it('resolves 48x48 pixel-art vignette URLs, event kickers, payoff tags, and bespoke playRoadForkSelect cues across all 4 Road Fork kinds', () => {
    const standard = createStandardRoadChoice(2);
    const tinker = createWanderingTinkerChoice(2);
    const elite = createEliteAmbushChoice(2);
    const shrine = createBloodShrineChoice(2, true);

    expect(getRoadForkChoiceDisplayMeta(standard, true, false)).toEqual({
      vignetteUrl: '/assets/ui/road_standard.png',
      kicker: 'SAFE ROUTE',
      payoffTag: '✓ ROUTE LOCKED IN',
      chosenBadge: 'CHOSEN',
      neutralRisk: true,
    });
    expect(getRoadForkChoiceDisplayMeta(tinker, true, true)).toEqual({
      vignetteUrl: '/assets/ui/road_wandering_tinker.png',
      kicker: 'CAMP FORGE',
      payoffTag: '⚒ 50% FORGE DISCOUNT ARMED',
      chosenBadge: 'SEALED',
      neutralRisk: true,
    });
    expect(getRoadForkChoiceDisplayMeta(elite, false, false)).toEqual({
      vignetteUrl: '/assets/ui/road_elite_ambush.png',
      kicker: 'HIGH STAKES',
      payoffTag: '⚔ ELITE SPOILS ARMED',
      chosenBadge: null,
      neutralRisk: false,
    });
    expect(getRoadForkChoiceDisplayMeta(shrine, true, true)).toEqual({
      vignetteUrl: '/assets/ui/road_blood_shrine.png',
      kicker: 'BLOOD PACT',
      payoffTag: '✦ PACT SEALED — SPOILS GRANTED',
      chosenBadge: 'SEALED',
      neutralRisk: false,
    });

    // Selecting each Road Fork choice fires its exact bespoke sfx.playRoadForkSelect cue
    const audioSpy = vi.spyOn(sfx, 'playRoadForkSelect');
    try {
      const base = useGameStore.getState();
      useGameStore.setState({
        combat: { ...base.combat, status: 'wave_clear' },
        roadChoices: [standard, elite],
        selectedRoadChoice: null,
        roadChoiceLocked: false,
      });

      expect(useGameStore.getState().selectRoadChoice(standard.id)).toBe(true);
      expect(audioSpy).toHaveBeenLastCalledWith('standard');

      expect(useGameStore.getState().selectRoadChoice(elite.id)).toBe(true);
      expect(audioSpy).toHaveBeenLastCalledWith('elite_ambush');

      useGameStore.setState({
        roadChoices: [tinker, shrine],
        selectedRoadChoice: null,
        roadChoiceLocked: false,
      });
      expect(useGameStore.getState().selectRoadChoice(tinker.id)).toBe(true);
      expect(audioSpy).toHaveBeenLastCalledWith('wandering_tinker');

      useGameStore.setState({
        roadChoices: [tinker, shrine],
        selectedRoadChoice: null,
        roadChoiceLocked: false,
      });
      expect(useGameStore.getState().selectRoadChoice(shrine.id)).toBe(true);
      expect(audioSpy).toHaveBeenLastCalledWith('blood_shrine');
    } finally {
      audioSpy.mockRestore();
    }
  });

  it('fires canvas shimmer bursts on emitRoadForkPayoff in normal motion and suppresses shimmer bursts under reducedMotion', () => {
    const burstSpy = vi.spyOn(particlesModule, 'spawnBurstParticles');
    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = { devicePixelRatio: 1 };

    try {
      const mockCtx = {
        fillStyle: '#000',
        strokeStyle: '#000',
        lineWidth: 1,
        lineCap: 'butt',
        lineJoin: 'miter',
        globalAlpha: 1,
        globalCompositeOperation: 'source-over',
        font: '12px sans-serif',
        textAlign: 'center',
        textBaseline: 'middle',
        imageSmoothingEnabled: false,
        save: () => {},
        restore: () => {},
        setTransform: () => {},
        translate: () => {},
        rotate: () => {},
        scale: () => {},
        beginPath: () => {},
        closePath: () => {},
        moveTo: () => {},
        lineTo: () => {},
        quadraticCurveTo: () => {},
        arc: () => {},
        ellipse: () => {},
        roundRect: () => {},
        rect: () => {},
        clip: () => {},
        fill: () => {},
        stroke: () => {},
        fillRect: () => {},
        strokeRect: () => {},
        clearRect: () => {},
        fillText: () => {},
        strokeText: () => {},
        measureText: (t: string) => ({ width: t.length * 7 }),
        drawImage: () => {},
      } as unknown as CanvasRenderingContext2D;

      const fakeCanvas = {
        clientWidth: 640,
        clientHeight: 640,
        width: 640,
        height: 640,
        getContext: () => mockCtx,
      } as unknown as HTMLCanvasElement;

      const loadout = computePlayerLoadout(createEmptyGrid());
      const combat = createCombatState(loadout, createCompanionSystem([]), 1, ALL_ENEMIES);
      const renderer = new CombatCanvasRenderer();

      // Normal motion -> emits shimmer burst particles across all 4 fork kinds
      renderer.render(fakeCanvas, combat, true, undefined, { reducedMotion: false });
      burstSpy.mockClear();
      for (const kind of ['standard', 'elite_ambush', 'blood_shrine', 'wandering_tinker'] as const) {
        emitRoadForkPayoff(kind);
      }
      expect(burstSpy).toHaveBeenCalledTimes(8);

      // Reduced motion -> suppresses canvas shimmer bursts completely
      renderer.render(fakeCanvas, combat, true, undefined, { reducedMotion: true });
      burstSpy.mockClear();
      for (const kind of ['standard', 'elite_ambush', 'blood_shrine', 'wandering_tinker'] as const) {
        emitRoadForkPayoff(kind);
      }
      expect(burstSpy).not.toHaveBeenCalled();
    } finally {
      (globalThis as { window?: unknown }).window = prevWindow;
      burstSpy.mockRestore();
    }
  });
});

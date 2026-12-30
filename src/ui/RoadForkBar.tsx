import { useEffect, useRef, useState } from 'react';
import { spriteAtlas } from '../assets/sprites';
import type { RoadChoice, RoadChoiceKind } from '../engine';
import { emitRoadForkPayoff } from '../renderer/combatCanvas';
import { useGameStore } from '../store/gameStore';

const KIND_META: Readonly<
  Record<
    RoadChoiceKind,
    {
      kicker: string;
      payoffTag: string;
      neutralRisk: boolean;
    }
  >
> = {
  standard: {
    kicker: 'SAFE ROUTE',
    payoffTag: '✓ ROUTE LOCKED IN',
    neutralRisk: true,
  },
  wandering_tinker: {
    kicker: 'CAMP FORGE',
    payoffTag: '⚒ 50% FORGE DISCOUNT ARMED',
    neutralRisk: true,
  },
  elite_ambush: {
    kicker: 'HIGH STAKES',
    payoffTag: '⚔ ELITE SPOILS ARMED',
    neutralRisk: false,
  },
  blood_shrine: {
    kicker: 'BLOOD PACT',
    payoffTag: '✦ PACT SEALED — SPOILS GRANTED',
    neutralRisk: false,
  },
};

export interface RoadForkChoiceDisplayMeta {
  vignetteUrl: string;
  kicker: string;
  payoffTag: string;
  chosenBadge: 'SEALED' | 'CHOSEN' | null;
  neutralRisk: boolean;
}

export function getRoadForkChoiceDisplayMeta(
  choice: Pick<RoadChoice, 'kind'>,
  isSelected: boolean,
  roadChoiceLocked: boolean,
): RoadForkChoiceDisplayMeta {
  const meta = KIND_META[choice.kind];
  return {
    vignetteUrl: spriteAtlas.getRoadForkVignetteUrl(choice.kind),
    kicker: meta.kicker,
    payoffTag: meta.payoffTag,
    chosenBadge: isSelected ? (roadChoiceLocked ? 'SEALED' : 'CHOSEN') : null,
    neutralRisk: meta.neutralRisk,
  };
}
export function RoadForkBar() {
  const isRoadForkOpen = useGameStore((state) => state.isRoadForkOpen);
  const combatStatus = useGameStore((state) => state.combat.status);
  const waveNumber = useGameStore((state) => state.combat.waveNumber);
  const roadChoices = useGameStore((state) => state.roadChoices);
  const selectedRoadChoice = useGameStore((state) => state.selectedRoadChoice);
  const roadChoiceLocked = useGameStore((state) => state.roadChoiceLocked);
  const pendingChestReveal = useGameStore((state) => state.pendingChestReveal);
  const pendingCompanionReveal = useGameStore((state) => state.pendingCompanionReveal);
  const selectRoadChoice = useGameStore((state) => state.selectRoadChoice);
  const closeRoadFork = useGameStore((state) => state.closeRoadFork);
  const startNextWave = useGameStore((state) => state.startNextWave);

  const [confirmChoiceId, setConfirmChoiceId] = useState<string | null>(null);
  const confirmTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (confirmTimerRef.current !== null) {
        window.clearTimeout(confirmTimerRef.current);
      }
    };
  }, []);

  if (
    !isRoadForkOpen ||
    combatStatus !== 'wave_clear' ||
    roadChoices.length === 0 ||
    pendingChestReveal ||
    pendingCompanionReveal
  ) {
    return null;
  }

  const nextWave = waveNumber + 1;
  const hasCampPact =
    roadChoiceLocked &&
    (selectedRoadChoice?.kind === 'blood_shrine' ||
      selectedRoadChoice?.kind === 'wandering_tinker');

  const handleSelectChoice = (choice: RoadChoice) => {
    const alreadySelected = selectedRoadChoice?.id === choice.id;
    const didSelect = selectRoadChoice(choice.id);
    if (!didSelect || alreadySelected) return;

    emitRoadForkPayoff(choice.kind);
    setConfirmChoiceId(choice.id);
    if (confirmTimerRef.current !== null) {
      window.clearTimeout(confirmTimerRef.current);
    }
    confirmTimerRef.current = window.setTimeout(() => {
      confirmTimerRef.current = null;
      setConfirmChoiceId((curr) => (curr === choice.id ? null : curr));
    }, 380);
  };

  const activeMeta = selectedRoadChoice ? KIND_META[selectedRoadChoice.kind] : null;

  return (
    <div
      className="road-fork-stage-wrap"
      role="dialog"
      aria-modal="true"
      aria-label={`Choose Wave ${nextWave} Path`}
    >
      <section className="road-fork-panel">
        <div className="road-fork-header">
          <div className="road-fork-heading-group">
            <span className="road-fork-kicker">ROAD AHEAD</span>
            <h2 className="road-fork-title">Choose Wave {nextWave} Path</h2>
          </div>
          <span
            className={[
              'road-fork-sub',
              selectedRoadChoice ? `road-fork-sub--${selectedRoadChoice.kind}` : '',
            ]
              .filter(Boolean)
              .join(' ')}
            aria-live="polite"
          >
            {activeMeta ? activeMeta.payoffTag : 'Pick a route'}
          </span>
        </div>

        <div className="road-fork-grid">
          {roadChoices.map((choice) => {
            const isSelected = selectedRoadChoice?.id === choice.id;
            const isDisabled = roadChoiceLocked && !isSelected;
            const isConfirming = confirmChoiceId === choice.id;
            const display = getRoadForkChoiceDisplayMeta(
              choice,
              isSelected,
              roadChoiceLocked,
            );

            return (
              <button
                key={choice.id}
                type="button"
                className={[
                  'road-fork-card',
                  `road-fork-card--${choice.kind}`,
                  isSelected ? 'road-fork-card--selected' : '',
                  isConfirming ? `road-fork-card--confirm road-fork-card--confirm-${choice.kind}` : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                disabled={isDisabled}
                aria-pressed={isSelected}
                onClick={() => handleSelectChoice(choice)}
              >
                <div className="road-fork-card-hero">
                  <div className={`road-fork-vignette-well road-fork-vignette-well--${choice.kind}`}>
                    <img
                      src={display.vignetteUrl}
                      alt=""
                      width={48}
                      height={48}
                      className="road-fork-vignette-img"
                      draggable={false}
                    />
                  </div>
                  <div className="road-fork-card-head-copy">
                    <div className="road-fork-card-top">
                      <span className={`road-fork-kind-tag road-fork-kind-tag--${choice.kind}`}>
                        {display.kicker}
                      </span>
                      {display.chosenBadge && (
                        <span className="road-fork-chosen-tag">{display.chosenBadge}</span>
                      )}
                    </div>
                    <span className="road-fork-card-name">{choice.title}</span>
                  </div>
                </div>

                <span className="road-fork-card-desc">{choice.subtitle}</span>

                <div className="road-fork-outcomes">
                  <span
                    className={`road-fork-risk ${
                      display.neutralRisk ? 'road-fork-risk--neutral' : ''
                    }`}
                  >
                    {choice.riskLabel}
                  </span>
                  <span className="road-fork-reward">✦ {choice.rewardLabel}</span>
                </div>
              </button>
            );
          })}
        </div>

        <div className="road-fork-footer">
          <button
            type="button"
            className="road-fork-back-btn"
            onClick={() => closeRoadFork(true)}
          >
            {hasCampPact ? '← Open Bag to Use' : '← Back to Bag'}
          </button>
          <button
            type="button"
            className="road-fork-launch-btn"
            disabled={!selectedRoadChoice}
            onClick={() => startNextWave()}
          >
            Begin Wave {nextWave} ▸
          </button>
        </div>
      </section>
    </div>
  );
}

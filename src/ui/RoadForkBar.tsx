import { useGameStore } from '../store/gameStore';

/**
 * Centered Obsidian & Gold Road Fork modal presented as the dedicated step after
 * the player clicks "Start Wave N+1" from the Backpack or Wave Cleared overlay.
 */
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

  return (
    <div
      className="road-fork-stage-wrap"
      role="dialog"
      aria-modal="true"
      aria-label={`Choose Wave ${nextWave} Path`}
    >
      <section className="road-fork-panel">
        <div className="road-fork-header">
          <span className="road-fork-title">Choose Wave {nextWave} Path</span>
          <span className="road-fork-sub">
            {roadChoiceLocked
              ? 'Pact Locked'
              : selectedRoadChoice
                ? `Selected: ${selectedRoadChoice.title}`
                : 'Select a route to continue'}
          </span>
        </div>

        <div className="road-fork-grid">
          {roadChoices.map((choice) => {
            const isSelected = selectedRoadChoice?.id === choice.id;
            const isDisabled = roadChoiceLocked && !isSelected;

            return (
              <button
                key={choice.id}
                type="button"
                className={`road-fork-card road-fork-card--${choice.kind} ${
                  isSelected ? 'road-fork-card--selected' : ''
                }`}
                disabled={isDisabled}
                aria-pressed={isSelected}
                onClick={() => selectRoadChoice(choice.id)}
              >
                <div className="road-fork-card-top">
                  <span className="road-fork-card-name">{choice.title}</span>
                  {isSelected && <span className="road-fork-chosen-tag">✓</span>}
                </div>
                <span className="road-fork-risk">{choice.riskLabel}</span>
                <span className="road-fork-reward">{choice.rewardLabel}</span>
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

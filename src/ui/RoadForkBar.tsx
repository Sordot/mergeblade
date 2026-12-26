import { useGameStore } from '../store/gameStore';

export function RoadForkBar() {
  const combatStatus = useGameStore((state) => state.combat.status);
  const waveNumber = useGameStore((state) => state.combat.waveNumber);
  const roadChoices = useGameStore((state) => state.roadChoices);
  const selectedRoadChoice = useGameStore((state) => state.selectedRoadChoice);
  const roadChoiceLocked = useGameStore((state) => state.roadChoiceLocked);
  const selectRoadChoice = useGameStore((state) => state.selectRoadChoice);

  if (combatStatus !== 'wave_clear' || roadChoices.length === 0) {
    return null;
  }

  return (
    <section className="road-fork-bar" aria-label="Choose Next Road">
      <div className="road-fork-header">
        <span className="road-fork-title">Choose Wave {waveNumber + 1} Path</span>
        <span className="road-fork-sub">
          {roadChoiceLocked
            ? 'Pact Locked'
            : selectedRoadChoice
              ? `Selected: ${selectedRoadChoice.title}`
              : 'Defaults to Standard Road'}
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
    </section>
  );
}

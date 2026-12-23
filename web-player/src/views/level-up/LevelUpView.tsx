import { LevelUpFlow } from "./LevelUpFlow";
import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { C } from "@/lib/theme";
import { Button } from "@/ui/Button";
import { BackBtn, Wrap } from "@/views/level-up/LevelUpParts";
import { LevelDownClassSection } from "./LevelDownClassSection";
import { LevelUpChoicesStep } from "./LevelUpChoicesStep";
import { LevelUpClassStep } from "./LevelUpClassStep";
import { LevelUpReviewStep } from "./LevelUpReviewStep";
import { useLevelUpWorkflow } from "./useLevelUpWorkflow";

export function LevelUpView() {
  const translateUi = useUiTranslation("playerUi");
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [reducingLevel, setReducingLevel] = useState(false);
  const model = useLevelUpWorkflow(id, navigate);
  const {
    char, classDetail, loading, error, setError, retryOptions, nextLevel, ownedClassDetails,
    classSpellOptionsLoaded, multiclassEligible, multiclassChoicesComplete, blockerText, saving,
    confirm,
  } = model;

  if (loading) return <Wrap><p style={{ color: C.muted }}>{translateUi("Loading…")}</p></Wrap>;
  if (!char) return <Wrap><p style={{ color: C.red }}>{error ?? "Character not found."}</p></Wrap>;
  if (!char.characterData?.characterBuild) return <Wrap>
    <p role="alert">This beta character uses the old save format. Rebuild it or convert its export before changing levels.</p>
    <BackBtn onClick={() => navigate(`/characters/${char.id}`)} />
  </Wrap>;
  if ((Array.isArray(char.characterData?.unresolvedClassOptionNames) && char.characterData.unresolvedClassOptionNames.length > 0) || Object.keys(char.characterData?.classOptionChoiceConflicts ?? {}).length > 0) return <Wrap>
    <p role="alert">Choose which class owns your unresolved class options in the character editor before changing levels.</p>
    <Button onClick={() => navigate(`/characters/${char.id}/edit`)}>Edit character</Button>
    <BackBtn onClick={() => navigate(`/characters/${char.id}`)} />
  </Wrap>;
  if (reducingLevel) return <Wrap>
    {error && <p role="alert" style={{ color: C.red }}>{error}</p>}
    <LevelDownClassSection
      char={char}
      onDone={() => navigate(`/characters/${char.id}`)}
      onError={setError}
      onCancel={() => setReducingLevel(false)}
      classDetails={ownedClassDetails}
    />
  </Wrap>;
  if (nextLevel > 20) {
    return (
      <Wrap>
        <p style={{ color: C.muted }}>{translateUi("Already at max level (20).")}</p>
        <Button variant="ghost" onClick={() => setReducingLevel(true)}>{translateUi("Reduce a class level")}</Button>
        <BackBtn onClick={() => navigate(`/characters/${char.id}`)} />
      </Wrap>
    );
  }

  const accentColor = C.accentHl;

  return (
    <Wrap>
      {/* Header */}
      {error && <div role="alert" style={{ color: C.red, marginBottom: 16 }}>
        <p>{error}</p>
        <Button variant="ghost" onClick={retryOptions}>{translateUi("Retry loading options")}</Button>
      </div>}
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 24 }}>
        <button
          onClick={() => navigate(`/characters/${char.id}`)}
          style={{ background: "none", border: "none", cursor: "pointer", color: C.muted, fontSize: "var(--fs-title)", padding: 0 }}
        >←</button>
        <div>
          <h1 style={{ margin: 0, fontSize: "var(--fs-title)", fontWeight: 900, color: C.text }}>{char.name}</h1>
          <div style={{ fontSize: "var(--fs-subtitle)", color: accentColor, fontWeight: 700, marginTop: 2 }}>
            {translateUi("Level")} {char.level} → <span style={{ color: "#fff" }}>{nextLevel}</span>
            {classDetail && <span style={{ color: C.muted, fontWeight: 400 }}> · {classDetail.name}</span>}
          </div>
        </div>
      </div>

      <LevelUpFlow
        classReady={Boolean(classDetail) && classSpellOptionsLoaded && multiclassEligible && multiclassChoicesComplete}
        blockers={blockerText}
        saving={saving}
        onConfirm={() => { void confirm(); }}
        onCancel={() => navigate(`/characters/${char.id}`)}
        confirmLabel={translateUi("⬆ Level Up to {{value1}}", { value1: nextLevel })}
        classStep={<LevelUpClassStep char={char} model={model} onReduceLevel={() => setReducingLevel(true)} />}
        choicesStep={<LevelUpChoicesStep char={char} model={model} />}
        reviewStep={<LevelUpReviewStep char={char} model={model} />}
      />
    </Wrap>
  );
}

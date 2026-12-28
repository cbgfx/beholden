import { useUiTranslation } from "../i18n/useUiTranslation";
import React from "react";
import { InfoPageLayout } from "../ui/InfoPageLayout";
import { Panel as SharedPanel } from "../ui/Panel";
import styles from "./InfoViews.module.css";

type InfoPanelProps = {
  title: React.ReactNode;
  children: React.ReactNode;
  style?: React.CSSProperties;
};

export type InfoViewProps = {
  PanelComponent?: React.ComponentType<InfoPanelProps>;
};

function useInfoViewComponents(props: InfoViewProps) {
  return {
    PanelComponent: props.PanelComponent ?? SharedPanel,
  };
}

function Question(props: { question: string; children: React.ReactNode }) {
  const translateUi = useUiTranslation("sharedUi");
  return (
    <div className={styles.question}>
      <div className={styles.questionTitle}>{translateUi(props.question)}</div>
      <div className={styles.questionBody}>{props.children}</div>
    </div>
  );
}

export function FaqView(props: InfoViewProps) {
  const translateUi = useUiTranslation("sharedUi");
  const { PanelComponent } = useInfoViewComponents(props);
  return (
    <InfoPageLayout title={translateUi("FAQ")}>
      <PanelComponent title={translateUi("Common questions")}>
        <Question question="Where is my data stored?">
          {translateUi("Locally on your machine, where it belongs. You own your data. I don't want your data; I have enough of my own clutter. If you lose it because you didn't use the export feature or back up Beholden.db, that’s between you and your gods.")}
        </Question>

        <Question question="Is this a VTT or a rules engine?">
          {translateUi("Neither... Beholden is a campaign tracker + combat helper. It does not try to enforce (all) rules or replace your table. Talk to your friends. As for Beholden World Builder, the interactive rendering engine, dynamic lighting, weather simulation and interconnected adventures... we've agreed not to discuss those in this particular FAQ.")}
        </Question>

        <Question question="Can I import monsters?">
          {translateUi("Yep! The compendium supports importing monster data. If you're missing a creature or a stat looks off, you can update the compendium or edit the monster directly in the app. It also allows you to add items, feats, backgrounds, spells, etc..")}
        </Question>

        <Question question="Does Beholden sync to the cloud?">
          {translateUi("No. But you can run it on a server on railway for example, and then share the URL with your players. Anyway you can deploy the app works.")}
        </Question>

        <Question question="Why make this?">
          {translateUi("Because I used to use a great app named FightClub5e, but it stopped working and the developer disappeared into a Bag of Holding. I wanted a free tool that did the same but better. My players also got spoiled by other character-sheet apps, so I've included some fun stuff like shared inventory, shared notes, and live damage.")}
        </Question>

        <Question question="When do updates come out?">
          {translateUi("When I have time and feel the app needs more. You can see my future endeavours on the updates page. I'm a solo indie dev with a day job, so updates come when they come. If you want to see something sooner, feel free to fork it on GitHub and submit a PR, or support me to speed things up.")}
        </Question>

        <Question question="Why should I support you?">
          {translateUi("Honestly? You don't have to. The code is open: if my support button offends you, set SUPPORT=false in your .env file, restart the server, and make it disappear. I’ll keep building this because I use it for my own games regardless. But if you do send a tip, you get to feel generous and I get warm fuzzy validation. Win-win.")}
        </Question>

        <Question question="I have a great idea!">
          {translateUi("That's not a question. I'm open to collaborating with people. If you have an idea for a feature or improvement, feel free to reach out on GitHub. I can't promise I'll implement every suggestion, but I'm always happy to hear feedback and consider new ideas. Or just fork it!")}
        </Question>

        <Question question="I noticed AI features... I hate AI.">
        {translateUi("It's literally just a system prompt. The app isn't running rogue neural nets in the background. It just gives you Markdown to hand to an LLM so it spits out clean, valid JSON for Beholden to read. It’s an optional tool to save you from hand-coding stat blocks. If you don't want to use it, don't copy the text. Problem solved.")}
        </Question>

        <Question question="So was this vibe coded?">
        {translateUi("If a year's worth of work is a vibe, then yes. Beholden was built with the assistance of three AI Stallions — Codex, Claude and Gemini, each more magnificent than the last — with me acting as project lead and systems architect. I oversee the architecture, audit implementations, conduct my own tests and use Beholden extensively at my own D&D table. Every major feature is developed around actual gameplay requirements. I've been a systems architect for close to a decade. AI-assisted development doesn't mean abandoning engineering principles, accountability or quality assurance. It means changing how the work gets done. If that's what you call vibe coding, then I've been vibing it. Oh, I asked AI to add the em-dashes on purpose.")}
        </Question>

        <Question question="I don't like <insert thing> about this app.">
          {translateUi("Oh. Well, that's too bad. I made this app for me and my friends, and it works for us. If you don't like it, you can fork it and change it to your liking. You sure as hell can’t complain about a year of work that I’m giving away for free.")}
        </Question>
      </PanelComponent>
    </InfoPageLayout>
  );
}

export function AboutView(props: InfoViewProps) {
  const translateUi = useUiTranslation("sharedUi");
  const { PanelComponent } = useInfoViewComponents(props);
  return (
    <InfoPageLayout title={translateUi("About Beholden")}>
      <PanelComponent title={translateUi("What is Beholden?")} style={{ marginBottom: 12 }}>
        <div className={styles.aboutSection}>
          {translateUi(
            "Beholden is an offline-friendly campaign tracker for tabletop RPGs who'd rather spend game night actually playing than wrestling with 20 tabs. It focuses on fast table flow whether you are running the world or tracking how you will collect a goblin's head. Beholden is designed to stay out of the way and let you focus on the game while rolling REAL dice. It is not a VTT.",
          )}
          <p>
            <a href="https://github.com/cbgfx/beholden" target="_blank" rel="noreferrer">
              GitHub
            </a>
          </p>
        </div>
      </PanelComponent>

      <PanelComponent title={translateUi("Design philosophy")} style={{ marginBottom: 12 }}>
        <ul className={styles.list}>
          <li className={styles.aboutListItem}>
            <b>{translateUi("Campaign-centric:")}</b> {translateUi("everything stays organized where it belongs.")}
          </li>
          <li className={styles.aboutListItem}>
            <b>{translateUi("Speed at the table:")}</b> {translateUi("fewer clicks, and instant clarity.")}
          </li>
          <li className={styles.aboutListItem}>
            <b>{translateUi("Offline-friendly:")}</b> {translateUi("data is stored locally on disk.")}
          </li>
          <li className={styles.aboutListItem}>
            <b>{translateUi("No magic wiring:")}</b> {translateUi("explicit data flow and predictable behavior.")}
          </li>
        </ul>
      </PanelComponent>

      <PanelComponent title={translateUi("Who made this?")}>
        <div style={{ lineHeight: 1.6 }}>
          {translateUi(
            "Beholden is made by an indie dev DM who wanted a tool that isn't bloated and actually serves his table. I just wanted something that works. I got fed up of half-baked apps that don't do what I want. This may not be your cup of tea, but it is mine. I have solid foundations here, and I will continue to build on them. If you like it, support me. If you think you can do better, fork it. If you have ideas, submit a PR. If you have complaints, scream it into the void, it's free, you don't get to complain about a year's work.",
          )}
        </div>
      </PanelComponent>
      <PanelComponent title={translateUi("License and attribution")} style={{ marginTop: 12 }}>
        <div style={{ lineHeight: 1.6 }}>
          <p>
            {"Copyright (c) 2026 "}
            <a href="https://github.com/cbgfx/beholden" target="_blank" rel="noreferrer">cbgfx</a>
            {". Beholden."}
          </p>
          <p>
            <a href="https://polyformproject.org/licenses/noncommercial/1.0.0" target="_blank" rel="noreferrer">
              PolyForm Noncommercial License 1.0.0
            </a>
            {". "}{translateUi("Preserve the original author attribution when sharing copies or modified versions. Uses outside the license's permitted purposes require separate permission.")}
          </p>
          <p>
            <a href="https://github.com/cbgfx/beholden/blob/main/THIRD_PARTY_NOTICES.md" target="_blank" rel="noreferrer">
              {translateUi("Third-party licenses and SRD attribution")}
            </a>
          </p>
        </div>
      </PanelComponent>
    </InfoPageLayout>
  );
}

export function UpdatesView(props: InfoViewProps) {
  const translateUi = useUiTranslation("sharedUi");
  const { PanelComponent } = useInfoViewComponents(props);
  return (
    <InfoPageLayout title={translateUi("Future Updates")}>
      <PanelComponent title={translateUi("Roadmap")} style={{ marginBottom: 12 }}>
        <ul className={styles.updateList}>
          <li><b>{translateUi("Ongoing:")}</b> {translateUi("Bug fixes")}</li>
          <li><b>{translateUi("Binder:")}</b> {translateUi("Timeline and Relationships")}</li>
          <li><b>{translateUi("Mobile:")}</b> {translateUi("Making the app Mobile Friendly")}</li>
          <li><b>{translateUi("Beholden World Builder:")}</b> {translateUi("An AI Skill to create maps and world.")}</li>
          <li><b>{translateUi("Plumbing:")}</b> {translateUi("Always fixing the plumbing")}</li>
        </ul>
      </PanelComponent>
    </InfoPageLayout>
  );
}

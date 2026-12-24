import { Button, Card, Field, Notice, PageHeader, Select } from "@muejam/ui";
import { type FormEvent, useEffect, useState } from "react";
import { useLocale } from "../i18n";
import {
  buildDemoStudioHref,
  type DemoPlanResult,
  type DemoTtsPreview,
  type DemoVoiceOption,
  listDemoVoices,
  prepareDemoPlan,
  previewDemoTts,
} from "./demo-api";
import { DemoScenesCard, DemoTtsCard } from "./demo-preview-cards";
import "./demo.css";

export function VoiceDemoPage() {
  const { locale } = useLocale();
  const isAr = locale === "ar";
  const copy = (en: string, ar: string) => (isAr ? ar : en);
  const [prompt, setPrompt] = useState("");
  const [voices, setVoices] = useState<readonly DemoVoiceOption[]>([]);
  const [selectedVoice, setSelectedVoice] = useState("");
  const [plan, setPlan] = useState<DemoPlanResult | null>(null);
  const [tts, setTts] = useState<DemoTtsPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    listDemoVoices()
      .then((loaded) => {
        if (!active) return;
        setVoices(loaded);
        if (loaded[0]) setSelectedVoice(loaded[0].voiceId);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  async function handlePrepare(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      setPlan(await prepareDemoPlan(prompt.trim()));
    } catch {
      setError(copy("Failed to prepare demo plan.", "تعذر تجهيز الخطة."));
    } finally {
      setBusy(false);
    }
  }

  async function handlePreviewVoice(): Promise<void> {
    const sampleText = plan?.scenes[0]?.narration ?? prompt.trim();
    if (!selectedVoice || sampleText.length === 0) return;
    setError(null);
    try {
      setTts(await previewDemoTts(selectedVoice, sampleText));
    } catch {
      setError(copy("Failed to generate TTS preview.", "تعذر توليد معاينة الصوت."));
    }
  }

  return (
    <div className="demo-layout" data-testid="voice-demo-page">
      <PageHeader
        eyebrow={copy("Voice-Led Demo", "تجربة صوتية")}
        title={copy("Start from prompt and voice", "ابدأ بالفكرة والصوت")}
        description={copy(
          "Prepare scenes from a prompt, preview a voice, then jump straight into Studio.",
          "حوّل وصفك إلى مشاهد، استمع لمعاينة الصوت، ثم انتقل إلى الاستوديو.",
        )}
        actions={
          <a className="btn btn--primary" data-hard-nav="studio" href={buildDemoStudioHref()}>
            {copy("Open in Studio", "فتح في الاستوديو")}
          </a>
        }
      />
      {error !== null ? <Notice tone="error">{error}</Notice> : null}
      <Card>
        <form className="mjs-app__form" onSubmit={(event) => void handlePrepare(event)}>
          <Field label={copy("Prompt or script", "الفكرة أو السكربت")} htmlFor="demo-prompt">
            <textarea
              id="demo-prompt"
              className="mj-input"
              rows={3}
              required
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
            />
          </Field>
          <Field label={copy("Voice selector", "اختر الصوت")} htmlFor="demo-voice">
            <Select
              id="demo-voice"
              value={selectedVoice}
              onChange={(event) => setSelectedVoice(event.target.value)}
            >
              {voices.length === 0 ? (
                <option value="">{copy("No voices loaded", "لا توجد أصوات متاحة")}</option>
              ) : null}
              {voices.map((voice) => (
                <option key={voice.voiceId} value={voice.voiceId}>
                  {isAr ? voice.displayNameAr : voice.displayNameEn} · {voice.dialect}
                </option>
              ))}
            </Select>
          </Field>
          <div className="mjs-app__row">
            <Button type="submit" variant="primary" disabled={busy}>
              {copy("Prepare scenes", "تجهيز المشاهد")}
            </Button>
            <Button
              type="button"
              variant="default"
              disabled={!selectedVoice}
              onClick={() => void handlePreviewVoice()}
            >
              {copy("Preview voice", "معاينة الصوت")}
            </Button>
          </div>
        </form>
      </Card>
      {tts ? <DemoTtsCard tts={tts} isAr={isAr} /> : null}
      {plan ? <DemoScenesCard plan={plan} isAr={isAr} /> : null}
    </div>
  );
}

export default VoiceDemoPage;

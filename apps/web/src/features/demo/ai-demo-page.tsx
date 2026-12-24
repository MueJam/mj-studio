import { Badge, Button, Card, CardHeader, Field, Notice, PageHeader } from "@muejam/ui";
import { type FormEvent, useState } from "react";
import { useLocale } from "../i18n";
import { type AiDemoResult, runAiDemo } from "./demo-api";
import "./demo.css";

export function AiDemoPage() {
  const { locale } = useLocale();
  const isAr = locale === "ar";
  const copy = (en: string, ar: string) => (isAr ? ar : en);
  const [prompt, setPrompt] = useState("");
  const [result, setResult] = useState<AiDemoResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (prompt.trim().length === 0) return;
    setError(null);
    setBusy(true);
    try {
      setResult(await runAiDemo(prompt.trim()));
    } catch {
      setError(copy("AI demo request failed.", "تعذر تشغيل تجربة الذكاء الاصطناعي."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="demo-layout" data-testid="ai-demo-page">
      <PageHeader
        eyebrow={copy("AI Demo Sandbox", "مختبر الذكاء الاصطناعي")}
        title={copy("Test structured AI output", "جرّب استجابة المساعد")}
        description={copy(
          "Send a sandbox prompt to inspect the structured demo response.",
          "أرسل طلباً تجريبياً لعرض الاستجابة المنظمة مباشرة.",
        )}
      />
      {error !== null ? <Notice tone="error">{error}</Notice> : null}
      <Card>
        <form className="mjs-app__form" onSubmit={(event) => void handleSubmit(event)}>
          <Field label={copy("Demo prompt", "النص التجريبي")} htmlFor="ai-demo-prompt">
            <textarea
              id="ai-demo-prompt"
              className="mj-input"
              rows={4}
              required
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
            />
          </Field>
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? copy("Running...", "جارٍ التشغيل...") : copy("Run demo", "إرسال")}
          </Button>
        </form>
      </Card>
      {result ? (
        <Card>
          <CardHeader title={copy("Structured output", "النتيجة")} action={<Badge>demo</Badge>} />
          <div className="demo-output" data-testid="ai-demo-output">
            {result.reply}
          </div>
        </Card>
      ) : null}
    </div>
  );
}

export default AiDemoPage;

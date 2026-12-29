/** Switching online AI on and off: which service, the key, the model and the limits. */
import { useEffect, useRef, useState } from "react";
import { Switch } from "react-aria-components";
import { useStore } from "zustand";
import { setOnlineAi, useEngineSettings } from "../engine/settings.ts";
import { isPhone, vaultName } from "../platform/device.ts";
import { Button, Dialog, TextField } from "../ui/primitives.tsx";
import { ask, listModels } from "./client.ts";
import { isStop, wordsOf } from "./problem.ts";
import {
  aiSettings,
  aiUsage,
  currentUsage,
  forgetAiSettings,
  LIMITS,
  type Model,
} from "./settings.ts";
import { TEST } from "./tasks/test.ts";
import { type Connection, getTransport, OLLAMA, OPENAI, type Transport } from "./transport.ts";
import "../engine/settings.css";
import "./ai-online.css";

const SERVICES = [
  { id: "anthropic", label: "Anthropic", provider: "anthropic", base: "" },
  { id: "openai", label: "OpenAI", provider: "compatible", base: OPENAI },
  { id: "ollama", label: "Ollama on this computer", provider: "compatible", base: OLLAMA },
  { id: "other", label: "Another compatible address", provider: "compatible", base: "" },
] as const;
type ServiceId = (typeof SERVICES)[number]["id"];

const serviceOf = (at: { provider: string; base: string }): ServiceId =>
  at.provider === "anthropic"
    ? "anthropic"
    : (SERVICES.find((s) => s.base && s.base === at.base)?.id ?? (at.base ? "other" : "anthropic"));

const number = (n: number) => n.toLocaleString("en-GB");

function Limit({ name, label }: { name: keyof typeof LIMITS; label: string }) {
  const value = useStore(aiSettings, (s) => s[name]);
  const [text, setText] = useState(String(value));
  const keep = () => {
    const { least, most } = LIMITS[name];
    const wanted = Number.parseInt(text.replace(/\D/g, ""), 10);
    const next = Number.isFinite(wanted) ? Math.min(most, Math.max(least, wanted)) : value;
    aiSettings.setState({ [name]: next });
    setText(String(next));
  };
  return (
    <TextField label={label} value={text} onChange={setText} onBlur={keep} inputMode="numeric" />
  );
}

export default function Setup({ onClose }: { onClose: () => void }) {
  const { onlineAi } = useEngineSettings();
  const settings = useStore(aiSettings);
  const usage = useStore(aiUsage);
  const [transport, setTransport] = useState<Transport | null>(null);
  const [connection, setConnection] = useState<Connection | null>(null);
  const [service, setService] = useState<ServiceId>(serviceOf(settings));
  const [base, setBase] = useState(service === "other" ? settings.base : "");
  const [key, setKey] = useState("");
  const [models, setModels] = useState<Model[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [said, setSaid] = useState<{ text: string; bad?: boolean } | null>(null);
  const work = useRef<AbortController | null>(null);

  useEffect(() => {
    currentUsage();
    void getTransport()
      .then(async (t) => {
        setTransport(t);
        setConnection(await t.connection());
      })
      .catch((error: unknown) => setSaid({ text: wordsOf(error), bad: true }));
    return () => work.current?.abort();
  }, []);

  const run = async (name: string, job: (signal: AbortSignal) => Promise<string | null>) => {
    work.current?.abort();
    const own = new AbortController();
    work.current = own;
    setBusy(name);
    setSaid(null);
    try {
      const text = await job(own.signal);
      if (text) setSaid({ text });
    } catch (error) {
      if (!isStop(error)) setSaid({ text: wordsOf(error), bad: true });
    } finally {
      if (work.current === own) setBusy(null);
    }
  };

  const chosen = SERVICES.find((s) => s.id === service) ?? SERVICES[0];
  const address = service === "other" ? base : chosen.base;
  const connected = connection !== null && serviceOf(connection) === service;

  const load = async (signal: AbortSignal) => {
    const found = await listModels(signal);
    setModels(found);
    return found.length === 0 ? "The service names no models. Type the name yourself." : null;
  };
  const connect = () =>
    run("connect", async (signal) => {
      if (!transport) return null;
      const next = await transport.connect(chosen.provider, address, key);
      setKey("");
      setConnection(next);
      setService(serviceOf(next));
      setModels(null);
      const same = settings.provider === next.provider && settings.base === next.base;
      aiSettings.setState({
        provider: next.provider,
        base: next.base,
        ...(!same && { model: null }),
      });
      return load(signal);
    });
  const test = () =>
    run("test", async (signal) => {
      const answer = await ask(TEST, signal);
      return `It works. ${number(answer.used)} tokens used.`;
    });
  const remove = () =>
    run("remove", async () => {
      await transport?.forget();
      setOnlineAi(false);
      forgetAiSettings();
      setConnection(null);
      setModels(null);
      return "The key and these settings were removed.";
    });

  const choose = (id: string) => {
    const known = models?.find((m) => m.id === id);
    const typed = { name: id, longest: null, pictures: null, brief: false, exact: false };
    aiSettings.setState({ model: id ? (known ?? { id, ...typed }) : null });
  };
  const { model } = settings;

  return (
    <Dialog title="Online AI" isOpen onOpenChange={(open) => !open && onClose()}>
      <div className="ai-setup">
        <ul className="ai-facts">
          <li>
            Optional. Rune works fully without it, and sends nothing until you ask for something.
          </li>
          <li>
            Sent each time: your request, and the texts, elements or pictures it is about. You can
            look at them first.
          </li>
          <li>
            It goes from this{" "}
            {transport?.keeps === "app" ? (isPhone() ? "device" : "computer") : "browser"} straight
            to the service you choose. What happens to it there is set out in their terms.
          </li>
          <li>The service bills your own account with them. Rune adds no charge.</li>
        </ul>
        <label className="field">
          <span className="field-label">Service</span>
          <select
            className="input"
            value={service}
            onChange={(e) => {
              setService(e.target.value as ServiceId);
              setKey("");
              setSaid(null);
            }}
          >
            {SERVICES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        {service === "other" ? (
          <TextField
            label="Address"
            value={base}
            onChange={setBase}
            placeholder="https://example.com/v1"
            hint="It must begin with https://, unless it is on this computer."
          />
        ) : null}
        <TextField
          label={service === "anthropic" || service === "openai" ? "Key" : "Key, if it needs one"}
          type="password"
          autoComplete="off"
          value={key}
          onChange={setKey}
          placeholder={connected && connection?.hasKey ? "Saved" : ""}
          hint={
            transport?.keeps === "app"
              ? `Kept in ${vaultName()}, never in a project.`
              : "Kept in this tab only. You enter it again after closing or reloading it."
          }
        />
        <div className="row">
          <Button
            variant={connected ? "default" : "primary"}
            isDisabled={
              !transport ||
              busy !== null ||
              (service === "other" && !base.trim()) ||
              ((service === "anthropic" || service === "openai") && !key.trim())
            }
            onPress={() => void connect()}
          >
            {busy === "connect" ? "Connecting" : "Connect"}
          </Button>
          {connected && !models ? (
            <Button isDisabled={busy !== null} onPress={() => void run("models", load)}>
              Show models
            </Button>
          ) : null}
        </div>
        {connected ? (
          <>
            {models && models.length > 0 ? (
              <label className="field">
                <span className="field-label">Model</span>
                <select
                  className="input"
                  value={model?.id ?? ""}
                  onChange={(e) => choose(e.target.value)}
                >
                  <option value="">Choose a model</option>
                  {model && !models.some((m) => m.id === model.id) ? (
                    <option value={model.id}>{model.name}</option>
                  ) : null}
                  {models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <TextField
                label="Model"
                value={model?.id ?? ""}
                onChange={(id) => choose(id.trim().slice(0, 200))}
                hint="Prices differ a lot between models. The service lists them."
              />
            )}
            <div className="ai-pair">
              <Limit name="perRequest" label="Most tokens for one request" />
              <Limit name="perMonth" label="Most tokens a month" />
            </div>
            <p className="hint">{number(usage.tokens)} tokens used this month, on this device.</p>
          </>
        ) : null}
        {connected || onlineAi ? (
          <Switch
            className="settings-row switch-row"
            isSelected={onlineAi}
            isDisabled={!onlineAi && !model}
            onChange={setOnlineAi}
          >
            <span>Use online AI</span>
            <span className="switch" aria-hidden />
          </Switch>
        ) : null}
        <p role="status" className={said?.bad ? "field-error" : "hint"}>
          {said?.text}
        </p>
      </div>
      <div className="dialog-actions">
        {connection || onlineAi ? (
          <Button variant="danger" isDisabled={busy !== null} onPress={() => void remove()}>
            Remove
          </Button>
        ) : null}
        {connected && model ? (
          busy === "test" ? (
            <Button onPress={() => work.current?.abort()}>Stop</Button>
          ) : (
            <Button isDisabled={busy !== null} onPress={() => void test()}>
              Test, a few tokens
            </Button>
          )
        ) : null}
        <Button variant={onlineAi || model ? "primary" : "default"} onPress={onClose}>
          Done
        </Button>
      </div>
    </Dialog>
  );
}

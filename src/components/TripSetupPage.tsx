import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Button, ConfigProvider, Input, InputNumber, Select, Switch } from "antd";
import { AutomationSection } from "./AutomationSettings";
import { DATE_STRATEGIES, DATE_SCAN_BUDGET, dateStrategy, dateStrategySummary } from "../lib/dateStrategy";
import { automationConfigIssue } from "../lib/automationReadiness";
import { browserTaskBlock } from "../lib/dashboardState";
import {
  ArrowLeftRight,
  BarChart3,
  Building2,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  FolderOpen,
  Play,
  Plus,
  RefreshCw,
  Save,
  SlidersHorizontal,
  Star,
  TrainFront,
  UserRoundSearch,
  X,
} from "lucide-react";
import { useRailWatchStore } from "../store/useRailWatchStore";
import { tripFingerprint } from "../store/railwatchStore";
import {
  MAX_CUSTOM_DATES,
  executionReference,
  expandTripDates,
  getDateRangeStatus,
  getTripDateStatus,
  orderedCustomDates,
  todayIso,
  useBeijingToday,
} from "../lib/tripDate";
import type { PassengerCandidates, RailWatchConfig, StationSearchResult, StationSuggestion, TripChoices, TripPreset } from "../types";
import type { CommandRunner, ConfirmDialog } from "./componentTypes";
import { PreferenceSection } from "./PreferenceSection";
import { TimerSettings } from "./TimerSettings";
import { TripPresetBar } from "./TripPresetBar";
import { Hint } from "./DisplayPrimitives";
import {
  PRIORITIES, REQUEST_MODES, delayPreview, isStrategyCustomized, modeDefaults,
  priorityDefaults, queryPriority, requestMode as getRequestMode,
  type QueryPriority, type RequestMode,
} from "../lib/queryStrategy";

const trainCodes = (value: string) => [...new Set(value.toUpperCase().split(/[,，、;；\s]+/).filter(Boolean))];

function StationField({ label, value, onChange, runCommand }: {
  label: string; value: string; onChange: (name: string) => void; runCommand: CommandRunner;
}) {
  const [items, setItems] = useState<StationSuggestion[]>([]);
  const [warning, setWarning] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const [searched, setSearched] = useState(false);
  useEffect(() => {
    const query = value.trim();
    if (!query) { setItems([]); setWarning(null); setSearched(false); return; }
    let current = true;
    setSearched(false);
    const timer = window.setTimeout(() => {
      void runCommand<StationSearchResult>("searchStations", { query, limit: 10 }).then(result => {
        if (!current) return;
        setItems(result?.items ?? []);
        setWarning(result?.warning ?? null);
        setSearched(Boolean(result));
      });
    }, 250);
    return () => { current = false; window.clearTimeout(timer); };
  }, [value, runCommand]);
  return <div className="trip-field">
    <label htmlFor={`station-${label}`}>{label}</label>
    {/* The suggestion list floats over the form so typing never shifts the neighbouring field. */}
    <div className="station-combobox">
      <span className="trip-input-shell"><Building2 size={15} />
        <Input id={`station-${label}`} aria-label={label} bordered={false} value={value}
          onFocus={() => setFocused(true)} onBlur={() => window.setTimeout(() => setFocused(false), 150)}
          onChange={event => onChange(event.target.value)} />
      </span>
      {focused && items.length > 0 ? <div className="station-suggestions" role="listbox" aria-label={`${label}联想`}>
        {items.map(item => <button type="button" role="option" aria-selected={value === item.name}
          key={`${item.name}-${item.code}`} onMouseDown={event => event.preventDefault()}
          onClick={() => { onChange(item.name); setFocused(false); }}>
          {item.name}<small>{item.pinyin || item.code}</small>
        </button>)}
      </div> : null}
    </div>
    {warning ? <small className="trip-date-hint" role="status">{warning}</small> : null}
    {!focused && searched && !warning && value.trim() && !items.some(item => item.name === value.trim())
      ? <small className="trip-date-hint" role="status">请从联想中选择完整站名</small> : null}
  </div>;
}

function NumberStepper({
  ariaLabel,
  decimals = 0,
  max,
  min,
  onChange,
  step,
  suffix,
  value,
}: {
  ariaLabel: string;
  decimals?: number;
  max: number;
  min: number;
  onChange: (value: number) => void;
  step: number;
  suffix?: string;
  value: number;
}) {
  const formatValue = (next: number) =>
    decimals > 0 ? next.toFixed(decimals) : String(next);

  const adjust = (delta: number) => {
    const next = Math.min(
      max,
      Math.max(min, Number((value + delta).toFixed(decimals))),
    );
    onChange(next);
  };

  return (
    <div className="trip-stepper-field">
      <span className="stepper-control" aria-label={ariaLabel}>
        <button
          aria-label={`减少${ariaLabel}`}
          onClick={() => adjust(-step)}
          type="button"
        >
          -
        </button>
        <strong>{formatValue(value)}</strong>
        <button
          aria-label={`增加${ariaLabel}`}
          onClick={() => adjust(step)}
          type="button"
        >
          +
        </button>
      </span>
      {suffix ? <span className="trip-stepper-suffix">{suffix}</span> : null}
    </div>
  );
}

function SegmentedControl<T extends string>({
  ariaLabel,
  onChange,
  options,
  value,
  disabledOptions = [],
}: {
  ariaLabel: string;
  onChange: (value: T) => void;
  options: readonly T[];
  value: T;
  disabledOptions?: readonly T[];
}) {
  return (
    <div aria-label={ariaLabel} className="segmented-control" role="group">
      {options.map((option) => (
        <button
          aria-pressed={value === option}
          className={
            value === option ? "segmented-option active" : "segmented-option"
          }
          disabled={disabledOptions.includes(option)}
          key={option}
          onClick={() => onChange(option)}
          type="button"
        >
          {option}
        </button>
      ))}
    </div>
  );
}

function CustomTripDates({ config, onChange }: {
  config: RailWatchConfig;
  onChange: (dates: string[]) => void;
}) {
  const [newDate, setNewDate] = useState("");
  const dates = orderedCustomDates(config.date, config.custom_dates);
  const isPrimary = (date: string) => Boolean(date) && date === config.date;
  const atLimit = dates.filter(date => !isPrimary(date)).length >= MAX_CUSTOM_DATES - 1;
  const canAdd = !atLimit && !dates.includes(newDate) && expandTripDates(newDate, "单日").length > 0;
  const moveDate = (index: number, offset: number) => {
    const next = [...dates];
    const target = index + offset;
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  };

  return <div className="trip-custom-dates trip-field" role="group" aria-labelledby="trip-custom-dates-label">
    <span id="trip-custom-dates-label">自定义日期</span>
    {dates.length > 0 && <ol className="trip-custom-date-list">
      {dates.map((date, index) => <li key={date}>
        <span className="mono">{date || "空日期"}</span>
        {isPrimary(date) && <small>首选</small>}
        <span className="trip-custom-date-actions">
          <Button type="text" size="small" aria-label={`上移日期 ${date || "空日期"}`} disabled={index === 0}
            onClick={() => moveDate(index, -1)}>↑</Button>
          <Button type="text" size="small" aria-label={`下移日期 ${date || "空日期"}`} disabled={index === dates.length - 1}
            onClick={() => moveDate(index, 1)}>↓</Button>
          {!isPrimary(date) && <Button type="text" size="small" aria-label={`移除日期 ${date || "空日期"}`}
            onClick={() => onChange(dates.filter(item => item !== date))}>移除</Button>}
        </span>
      </li>)}
    </ol>}
    <div className="trip-input-with-action">
      <input aria-label="新增出发日期" className="native-input" type="date" value={newDate} disabled={atLimit}
        onChange={event => setNewDate(event.target.value)} />
      <Button disabled={!canAdd} onClick={() => { onChange([...dates, newDate]); setNewDate(""); }}>添加日期</Button>
    </div>
    {atLimit && <small className="field-help">已选择最多 5 个日期</small>}
    {dates.length > 3 && config.auto_alternate && config.alternate_mode === "multiple" &&
      <small className="trip-date-hint is-warning" role="status">多组合候补最多提交前 3 个日期</small>}
  </div>;
}

function parsePassengers(value: string) {
  return value
    .split(/[,，、]/)
    .map((name) => name.trim())
    .filter(Boolean);
}

function formatPassengers(names: string[]) {
  return names.join("，");
}

export function TripSetupPage({
  busy,
  confirm,
  runCommand,
}: {
  busy: string | null;
  confirm: ConfirmDialog;
  runCommand: CommandRunner;
}) {
  const config = useRailWatchStore((state) => state.config);
  const setConfig = useRailWatchStore((state) => state.setConfig);
  const setActiveTripPreset = useRailWatchStore(state => state.setActiveTripPreset);
  const savedConfig = useRailWatchStore(state => state.savedConfig);
  const tripInitialized = useRailWatchStore(state => state.tripInitialized);
  const savedAt = useRailWatchStore(state => state.savedAt);
  const configSaveError = useRailWatchStore(state => state.configSaveError);
  const draftRead = useRailWatchStore(state => state.draftRead);
  const draftSaveState = useRailWatchStore(state => state.draftSaveState);
  const draftError = useRailWatchStore(state => state.draftError);
  const applyDraft = useRailWatchStore(state => state.applyDraft);
  const dismissDraft = useRailWatchStore(state => state.dismissDraft);
  const markConfigSaved = useRailWatchStore(state => state.markConfigSaved);
  const dateRange = config.date_range || "单日";
  const formalDirty = savedConfig ? tripFingerprint(config) !== tripFingerprint(savedConfig) : false;
  const formatSavedAt = (at: number | null) => at === null ? "未知" : new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).format(new Date(at * 1000));
  const saveStatus = !tripInitialized ? "正在加载已保存行程"
    : configSaveError ? "保存失败"
      : draftError ? "草稿保存失败"
        : formalDirty ? draftSaveState === "saving" ? "正在自动保存…" : "有未保存的修改"
          : "已保存";
  const priority = queryPriority(config);
  const requestMode = getRequestMode(config);
  const preview = delayPreview(config);
  const customized = isStrategyCustomized(config);
  const [passengerDraft, setPassengerDraft] = useState("");
  const [passengerError, setPassengerError] = useState("");
  const [passengerCandidates, setPassengerCandidates] = useState<PassengerCandidates | null>(null);
  const [readingPassengers, setReadingPassengers] = useState(false);
  const [choices, setChoices] = useState<TripChoices>({ recent_routes: [], favorites: [] });
  const [trainNotice, setTrainNotice] = useState("");
  const [specificTrainMode, setSpecificTrainMode] = useState(() => Boolean(config.train_code.trim()));
  const [stationRevision, setStationRevision] = useState(0);
  const pageSection = useRailWatchStore(state => state.pageSection);
  const navigate = useRailWatchStore(state => state.setActivePage);
  const [step, setStep] = useState(() => pageSection === "trip-timer" ? 3 : pageSection === "trip-trains" ? 2 : 1);
  const [editingChoices, setEditingChoices] = useState(false);
  const [starting, setStarting] = useState(false);
  const startLock = useRef(false);
  const formRef = useRef<HTMLFieldSetElement>(null);
  useEffect(() => {
    if (formRef.current) formRef.current.scrollTop = 0;
  }, [step]);
  useEffect(() => {
    if (step === 3 && editingChoices) document.getElementById("trip-trains")?.scrollIntoView?.({ block: "start" });
  }, [step, editingChoices]);
  const tripBundleImporting = useRailWatchStore(state => state.tripBundleImporting);
  const tripPresetsVersion = useRailWatchStore(state => state.tripPresetsVersion);
  const automationNeedsTrain = config.auto_submit || config.auto_alternate;

  useEffect(() => {
    if (config.train_code.trim() || automationNeedsTrain) setSpecificTrainMode(true);
  }, [config.train_code, automationNeedsTrain]);

  useEffect(() => {
    if (tripBundleImporting) return;
    let current = true;
    void runCommand<TripChoices>("loadTripChoices").then(result => {
      if (!current) return;
      if (result && Array.isArray(result.recent_routes) && Array.isArray(result.favorites)) setChoices(result);
    });
    return () => { current = false; };
  }, [runCommand, tripPresetsVersion, tripBundleImporting]);

  const update = (patch: Partial<RailWatchConfig>) => setConfig(patch);
  const today = useBeijingToday();
  const windowDays = useRailWatchStore(
    (state) => state.runtime.date_policy?.presale_window_days,
  );
  const loadedSeatCapabilities = useRailWatchStore(state => state.runtime.seat_capabilities);
  const seatCapabilities = loadedSeatCapabilities ?? [];
  const automationIssue = automationConfigIssue(config, loadedSeatCapabilities);
  const monitoring = useRailWatchStore((state) => state.status.monitoring);
  const order = useRailWatchStore((state) => state.status.order);
  const queryBlock = browserTaskBlock(monitoring, order, "查询");
  const passengerBlock = browserTaskBlock(monitoring, order, "读取乘客");
  const tripDateStatus = getTripDateStatus(config.date, today, windowDays);
  const rangeStatus = getDateRangeStatus(
    config.date,
    config.date_range,
    executionReference(config, today),
    windowDays,
    config.custom_dates,
  );
  const passengerNames = useMemo(
    () => parsePassengers(config.passengers),
    [config.passengers],
  );
  const selectedSeats = useMemo(() => {
    const seats = config.seat_keyword.split(/[,，、;；\s]+/).filter(Boolean);
    return seats.includes("不限") ? [] : seats;
  }, [config.seat_keyword]);
  const needsSpecificSeat = config.auto_submit || config.auto_alternate;
  const steps = [
    { id: 1, title: "去哪儿", description: "路线与日期" },
    { id: 2, title: "怎么坐", description: "车次、席别与乘客" },
    { id: 3, title: "何时抢", description: "有票、候补与定时" },
    { id: 4, title: "核对开始", description: "确认配置并启动" },
  ] as const;
  const routeIssue = !config.from_station_cn.trim() || !config.to_station_cn.trim()
      ? "请填写出发站和到达站"
      : config.from_station_cn.trim() === config.to_station_cn.trim()
        ? "出发站和到达站不能相同"
        : !rangeStatus.valid.length
          ? "请选择有效的出发日期"
          : "";
  const stepIssue = routeIssue || (step === 3 ? automationIssue : "");
  const forwardBlocked = (next: number) =>
    next > step && ((next > 1 && !!routeIssue) || (next === 4 && !!automationIssue));
  const goToStep = (next: number) => {
    if (forwardBlocked(next)) return;
    setStep(Math.min(4, Math.max(1, next)));
  };
  const startMonitoring = async () => {
    if (startLock.current || busy || !tripInitialized || queryBlock || automationIssue || routeIssue) return;
    startLock.current = true;
    setStarting(true);
    try {
      const snapshot = structuredClone(config);
      const saved = await runCommand<RailWatchConfig>("saveConfig", { config: snapshot });
      if (!saved) return;
      const started = await runCommand<{ monitoring: boolean }>("startMonitor",
        { config: snapshot, expected_dates: [...rangeStatus.valid] }, "监控已启动");
      if (started?.monitoring) navigate("购票监控", "monitor-controls");
    } finally {
      startLock.current = false;
      setStarting(false);
    }
  };
  const selectedTrains = useMemo(() => trainCodes(config.train_code), [config.train_code]);
  const currentFavorite = choices.favorites.find(item => item.from_station === config.from_station_cn.trim() &&
    item.to_station === config.to_station_cn.trim());
  const setRoute = (from: string, to: string) => {
    if ((from !== config.from_station_cn || to !== config.to_station_cn) && selectedTrains.length) {
      setTrainNotice("路线已变化，现有目标车次会保留，请核对。");
    }
    update({ from_station_cn: from, to_station_cn: to });
  };
  const moveTrain = (index: number, delta: number) => {
    const next = [...selectedTrains];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    update({ train_code: next.join(", ") });
  };
  const saveFavorites = async () => {
    const result = await runCommand<TripChoices>("saveTrainFavorites", {
      from_station: config.from_station_cn.trim(), to_station: config.to_station_cn.trim(), trains: selectedTrains,
    }, "当前路线的车次收藏已保存");
    if (result) setChoices(result);
  };

  const queryTrains = async () => {
    const result = await runCommand("analyzeQuery", { config });
    if (result) navigate("购票监控", "monitor-controls");
  };

  const swapStations = () => {
    setRoute(config.to_station_cn, config.from_station_cn);
  };

  const applyPreset = (preset: TripPreset) => {
    setConfig(preset.config);
    setActiveTripPreset(preset.id);
    setSpecificTrainMode(Boolean(preset.config.train_code?.trim()) || Boolean(preset.config.auto_submit || preset.config.auto_alternate));
    setTrainNotice("");
    setPassengerCandidates(null);
  };

  const toggleSeat = (seat: string) => {
    if (seat === "不限") {
      update({ seat_keyword: "" });
      return;
    }

    if (selectedSeats.includes(seat)) {
      const filtered = selectedSeats.filter((item) => item !== seat);
      update({ seat_keyword: filtered.length ? filtered.join("，") : "" });
      return;
    }

    update({ seat_keyword: [...selectedSeats, seat].join("，") });
  };

  const addPassenger = () => {
    const name = passengerDraft.trim();
    if (!name) { setPassengerError("请输入乘客姓名。"); return; }
    if (name.length > 40 || /[,，、\r\n]/.test(name)) { setPassengerError("姓名格式无效，请输入单个完整姓名。"); return; }
    if (passengerNames.includes(name)) { setPassengerError("乘客姓名重复，请核对官方页面中的身份信息。"); return; }
    if (passengerNames.length >= 20) { setPassengerError("最多配置 20 位乘客。"); return; }
    const nextNames = [...passengerNames, name];
    update({
      passengers: formatPassengers(nextNames),
      passenger_count: Math.max(1, nextNames.length),
    });
    setPassengerDraft("");
    setPassengerError("");
  };

  const removePassenger = (index: number) => {
    const nextNames = passengerNames.filter((_, position) => position !== index);
    update({
      passengers: formatPassengers(nextNames),
      passenger_count: Math.max(1, nextNames.length || 1),
      passenger_selections: (config.passenger_selections ?? []).filter(item => item.name !== passengerNames[index]),
    });
  };

  const readPassengers = async () => {
    if (readingPassengers || busy || passengerBlock) return;
    setReadingPassengers(true);
    setPassengerCandidates(null);
    try {
      const result = await runCommand<PassengerCandidates>("readPassengers");
      setPassengerCandidates(result ?? { items: [], warning: "读取未完成，请检查浏览器状态后重试。" });
    } catch {
      setPassengerCandidates({ items: [], warning: "读取未完成，请检查浏览器状态后重试。" });
    } finally {
      setReadingPassengers(false);
    }
  };

  const addCandidate = (candidate: PassengerCandidates["items"][number]) => {
    if (candidate.ambiguous || candidate.ticket_type !== "adult" || passengerNames.includes(candidate.name)) return;
    if (passengerNames.length >= 20) { setPassengerError("最多配置 20 位乘客。"); return; }
    const next = [...passengerNames, candidate.name];
    update({ passengers: formatPassengers(next), passenger_count: next.length,
      passenger_selections: [...(config.passenger_selections ?? []), {
        name: candidate.name, ticket_type: candidate.ticket_type, identity_hint: candidate.identity_hint,
      }] });
    setPassengerError("");
  };

  const handlePriorityChange = (next: string) => {
    const key = (Object.keys(PRIORITIES) as QueryPriority[]).find((key) => PRIORITIES[key].label === next);
    if (key) update(priorityDefaults(key));
  };

  const handleRequestModeChange = (next: RequestMode) => {
    update(modeDefaults(next));
  };

  const loadConfig = async () => {
    if (formalDirty && !await confirm("恢复上次保存", "当前编辑尚未正式保存，恢复上次保存会覆盖这些修改。是否继续？")) return;
    const loaded = await runCommand<RailWatchConfig>("loadConfig");
    if (loaded) {
      setConfig(loaded);
      setActiveTripPreset(null);
      setSpecificTrainMode(Boolean(loaded.train_code.trim()) || Boolean(loaded.auto_submit || loaded.auto_alternate));
      setTrainNotice("");
      markConfigSaved(loaded, savedAt ?? Date.now() / 1000);
    }
  };

  const saveConfig = async () => {
    if (!tripInitialized) return;
    if (tripDateStatus.expired) {
      const accepted = await confirm(
        "出发日期已过期",
        `保存的出发日期（${config.date}）早于今天，执行时将跳过无效日期。是否仍要保存？`,
      );
      if (!accepted) {
        return;
      }
    }
    const result = await runCommand<RailWatchConfig>("saveConfig", { config }, "设置已保存");
    if (result) {
      const next = await runCommand<TripChoices>("loadTripChoices");
      if (next && Array.isArray(next.recent_routes) && Array.isArray(next.favorites)) setChoices(next);
    }
  };

  const restoreDraft = () => {
    applyDraft();
    if (draftRead.status === "available") {
      const restored = draftRead.draft.config;
      setSpecificTrainMode(Boolean(restored.train_code?.trim()) || Boolean(restored.auto_submit || restored.auto_alternate));
    }
  };

  return (
    <div className="trip-setup-workspace">
      <section className="trip-setup-card" data-step={step}>
        <header className="trip-setup-head">
          <div className="trip-save-status" role="status">
            <i className={"lamp " + (formalDirty || configSaveError || draftError ? "wait" : "go")} aria-hidden="true" />
            <strong>{saveStatus}</strong>
            {!formalDirty && savedAt !== null ? <span className="mono">{formatSavedAt(savedAt)}</span> : null}
            {monitoring ? <span>修改将在下次运行生效</span> : null}
            {!tripInitialized ? <span role="alert">已保存的行程尚未加载，加载完成前暂不可编辑。</span> : null}
            {configSaveError ? <span role="alert">保存失败：{configSaveError}</span> : null}
            {draftError ? <span role="alert">草稿保存失败：{draftError}</span> : null}
          </div>
          <div className="trip-head-actions">
            <Button
              size="small" type="text" icon={<Save size={15} />}
              loading={busy === "saveConfig"}
              disabled={!tripInitialized}
              onClick={() => void saveConfig()}
            >
              保存配置
            </Button>
            <TripPresetBar config={config} confirm={confirm} runCommand={runCommand}
              onApply={applyPreset} disabled={!tripInitialized} />
            <Button
              className="trip-load-button"
              icon={<FolderOpen size={15} />}
              loading={busy === "loadConfig"}
              disabled={!tripInitialized}
              onClick={() => void loadConfig()}
            >
              恢复上次保存
            </Button>
          </div>
        </header>
        {draftRead.status === "available" ? <div className="trip-draft-recovery" role="group" aria-label="恢复行程草稿">
          <span>发现未保存的草稿 · <span className="mono">{formatSavedAt(draftRead.draft.saved_at)}</span></span>
          <Button size="small" type="primary" onClick={restoreDraft}>恢复草稿</Button>
          <Button size="small" type="text" onClick={dismissDraft}>使用已保存配置</Button>
        </div> : null}
        {draftRead.status === "invalid" ? <div className="trip-draft-recovery" role="alert">{draftRead.warning}</div> : null}

        <nav className="trip-wizard-steps" aria-label="行程配置步骤">
          {steps.map(item => <button
            aria-current={step === item.id ? "step" : undefined}
            className={`trip-wizard-step${step === item.id ? " active" : ""}${step > item.id ? " complete" : ""}`}
            key={item.id}
            disabled={starting || forwardBlocked(item.id)}
            onClick={() => goToStep(item.id)}
            type="button"
          >
            <span className="trip-wizard-step-number">{step > item.id ? <Check size={14} /> : item.id}</span>
            <span><strong>{item.title}</strong><small>{item.description}</small></span>
          </button>)}
        </nav>

        {/* Edits made before the saved trip loads would be based on defaults
            (e.g. adding a passenger would drop the saved ones), so wait for it. */}
        <ConfigProvider componentDisabled={!tripInitialized}>
        <fieldset ref={formRef} className="trip-setup-form-scroll trip-setup-grid" disabled={!tripInitialized || starting}>
          <section className={`trip-ticket-card${editingChoices && needsSpecificSeat && step === 3 ? " edit-choices" : ""}`} id="trip-basics">
            <header className="trip-basics-header">
              <span className="section-icon-badge is-primary" aria-hidden="true">
                <TrainFront size={16} />
              </span>
              <div className="trip-basics-title">
                <h2>{step === 1 ? "路线与日期" : "车次、席别与乘车人"}</h2>
              </div>
              <Button size="small" className="trip-station-refresh" icon={<RefreshCw size={13} />}
                loading={busy === "refreshStations"} onClick={() => void runCommand("refreshStations", {}, "站码数据已更新").then(result => {
                  if (result) setStationRevision(value => value + 1);
                })}>更新站码数据</Button>
            </header>
            <div className="trip-basics-body">
              {automationIssue ? <Alert type="warning" showIcon message="自动化配置待完善" description={automationIssue} /> : null}
              <div className="trip-route-hero wizard-pane wizard-pane-1">
                <div className="trip-form-row trip-form-row--stations">
                  <StationField key={`from-${stationRevision}`} label="出发站" value={config.from_station_cn} runCommand={runCommand}
                    onChange={value => setRoute(value, config.to_station_cn)} />
                  <button
                    aria-label="交换出发站与到达站"
                    className="trip-swap-button"
                    onClick={swapStations}
                    type="button"
                  >
                    <ArrowLeftRight size={15} />
                  </button>
                  <StationField key={`to-${stationRevision}`} label="到达站" value={config.to_station_cn} runCommand={runCommand}
                    onChange={value => setRoute(config.from_station_cn, value)} />
                </div>
                {(config.from_station_cn.trim() && config.from_station_cn.trim() === config.to_station_cn.trim())
                  || trainNotice
                  || choices.recent_routes.length > 0 ? (
                  <div className="trip-route-meta">
                    {config.from_station_cn.trim() && config.from_station_cn.trim() === config.to_station_cn.trim()
                      ? <small className="trip-date-hint is-danger" role="alert">出发站和到达站不能相同</small> : null}
                    {trainNotice ? <small className="trip-date-hint" role="status">{trainNotice}</small> : null}
                    {choices.recent_routes.length ? <div className="trip-route-choices" aria-label="最近路线">
                      <span>最近</span>{choices.recent_routes.map(route => <button type="button"
                        key={`${route.from_station}-${route.to_station}`} onClick={() => setRoute(route.from_station, route.to_station)}>
                        {route.from_station} → {route.to_station}
                      </button>)}
                    </div> : null}
                  </div>
                ) : null}
              </div>

              <div className="trip-schedule-grid wizard-pane wizard-pane-1">
                <label className="trip-field">
                  <span>出发日期</span>
                  <span className="trip-input-shell">
                    <CalendarDays size={15} />
                    <input
                      aria-label="出发日期"
                      className="native-input trip-native-input"
                      type="date"
                      min={todayIso(today)}
                      value={config.date}
                      onChange={(event) => update({ date: event.target.value })}
                    />
                  </span>
                  {tripDateStatus.warning ? (
                    <small className="trip-date-hint is-warning">
                      {tripDateStatus.warning}
                    </small>
                  ) : null}
                  {rangeStatus.invalid ? <small className="trip-date-hint">请输入有效日期</small>
                    : config.date_range !== "单日" || rangeStatus.skipped.length ? <small className="trip-date-hint">
                      实际查询 {rangeStatus.valid.map(date => date.slice(5)).join("、") || "无"}
                      {rangeStatus.skipped.length ? ` · 跳过 ${rangeStatus.skipped.map(date => date.slice(5)).join("、")}` : ""}
                    </small> : null}
                </label>
                <div className="trip-field trip-date-range">
                  <span>日期范围</span>
                  <SegmentedControl
                    ariaLabel="日期范围"
                    options={["单日", "±1天", "±2天", "自定义"] as const}
                    value={dateRange}
                    onChange={(next) => update({ date_range: next })}
                  />
                </div>
                {dateRange === "自定义" &&
                  <CustomTripDates config={config} onChange={custom_dates => update({ custom_dates })} />}
                <div className="trip-field">
                  <span className="trip-field-label-with-help">多日期策略
                    <Hint label="多日期策略" text={dateStrategySummary(config)} /></span>
                  <Select aria-label="多日期策略" className="trip-select" value={dateStrategy(config)}
                    disabled={dateRange === "单日"}
                    options={Object.entries(DATE_STRATEGIES).map(([value, policy]) => ({ value, label: policy.label }))}
                    onChange={value => update({ date_strategy: value })} />
                  {dateStrategy(config) === "inventory_first" && dateRange !== "单日" ? <label className="trip-field">
                    <span>跨日期扫描预算（秒）</span>
                    <InputNumber aria-label="跨日期扫描预算（秒）" className="trip-select"
                      min={DATE_SCAN_BUDGET.min_budget_seconds} max={DATE_SCAN_BUDGET.max_budget_seconds} precision={0}
                      value={config.date_scan_budget_seconds ?? DATE_SCAN_BUDGET.scan_budget_seconds}
                      onChange={value => { if (value !== null) update({ date_scan_budget_seconds: value }); }} />
                  </label> : null}
                </div>
              </div>

              <div id="trip-trains" className="trip-subsection wizard-pane wizard-pane-2 trip-train-section">
                <div className="trip-field">
                  <div className="trip-subsection-head">
                    <span className="trip-field-label-with-help">车次
                      <Hint text="仅查询时可以不限车次；自动提交或候补必须指定明确车次。指定多个车次时，按下方顺序优先。" /></span>
                    <span className="trip-train-actions">
                      <Button size="small" disabled={!!busy || !!queryBlock || !!routeIssue}
                        loading={busy === "analyzeQuery"}
                        title="查询结果会在购票监控页显示，可勾选后加入行程"
                        onClick={() => void queryTrains()}>查询车次</Button>
                      <Button size="small" className="trip-inline-button" icon={<Star size={14} />}
                        disabled={!selectedTrains.length || !!busy}
                        onClick={() => void saveFavorites()} type="default">收藏</Button>
                    </span>
                  </div>
                  <div className="trip-train-scope">
                    <SegmentedControl
                      ariaLabel="车次范围"
                      options={["不限车次", "指定车次"] as const}
                      value={specificTrainMode ? "指定车次" : "不限车次"}
                      disabledOptions={automationNeedsTrain ? ["不限车次"] as const : []}
                      onChange={(next) => {
                        setSpecificTrainMode(next === "指定车次");
                        if (next === "不限车次") update({ train_code: "" });
                      }}
                    />
                    <small className="trip-train-scope-note">
                      {automationNeedsTrain
                        ? "自动提交／候补需要明确车次，请填写或从查询结果中选择。"
                        : specificTrainMode
                          ? "只监控下方填写或加入的车次。"
                          : "监控这条路线的全部车次，不需要逐个选择。"}
                    </small>
                  </div>
                  <span className="trip-input-with-action">
                    <span className="trip-input-shell">
                      <TrainFront size={15} />
                      <Input aria-label="车次" bordered={false} allowClear={specificTrainMode}
                        disabled={!specificTrainMode}
                        placeholder={specificTrainMode ? "如：G1, G2, D3" : "当前为不限车次"}
                        value={config.train_code} onChange={event => update({ train_code: event.target.value.toUpperCase() })} />
                    </span>
                  </span>
                  {currentFavorite?.trains.length ? <span className="trip-route-choices">
                    <span>收藏</span><button type="button" onClick={() => update({ train_code: currentFavorite.trains.join(", ") })}>
                      应用 {currentFavorite.trains.join("、")}
                    </button>
                  </span> : null}
                  {selectedTrains.length > 1 ? <span className="trip-train-order" aria-label="车次优先顺序">
                    {selectedTrains.map((code, index) => <span key={code}>
                      <em>{index + 1}</em>{code}
                      <button type="button" aria-label={`上移 ${code}`} disabled={index === 0} onClick={() => moveTrain(index, -1)}>↑</button>
                      <button type="button" aria-label={`下移 ${code}`} disabled={index === selectedTrains.length - 1} onClick={() => moveTrain(index, 1)}>↓</button>
                    </span>)}
                  </span> : null}
                </div>
              </div>

              <div className="trip-subsection wizard-pane wizard-pane-2">
                <div className="trip-field">
                  <div className="trip-subsection-head">
                    <span className="trip-field-label-with-help">席别
                      <Hint text="可多选，按选择顺序优先。标记「仅提醒」的席别只查询和通知，由你在官网购买；卧铺铺位由官网分配。" /></span>
                    <small className="trip-subsection-meta">
                      {selectedSeats.length ? `已选 ${selectedSeats.length} 项` : needsSpecificSeat ? "请选择席别" : "不限席别"}
                    </small>
                  </div>
                  <div aria-label="席别" className="chip-group" role="group">
                    {!needsSpecificSeat && <button type="button" aria-pressed={!selectedSeats.length}
                      className={selectedSeats.length ? "chip-option" : "chip-option active"}
                      onClick={() => toggleSeat("不限")}>不限</button>}
                    {seatCapabilities.filter(seat => seat.query).map((capability) => {
                      const seat = capability.name;
                      const limit = !capability.regular && !capability.alternate ? "仅提醒"
                        : !capability.alternate ? "不可候补" : !capability.regular ? "仅候补" : "";
                      return (
                      <button
                        aria-pressed={selectedSeats.includes(seat)}
                        className={
                          selectedSeats.includes(seat)
                            ? "chip-option active"
                            : "chip-option"
                        }
                        key={seat}
                        onClick={() => toggleSeat(seat)}
                        type="button"
                      >
                        {seat}{limit ? <small>{limit}</small> : null}
                      </button>
                    );})}
                  </div>
                  {!seatCapabilities.length ? <small className="field-help">席别信息尚未加载，请检查运行环境。</small> : null}
                  {selectedSeats.length > 1 ? <span className="trip-train-order" aria-label="席别优先顺序">
                    {selectedSeats.map((seat, index) => <span key={seat}><em>{index + 1}</em>{seat}
                      <button type="button" aria-label={`上移席别 ${seat}`} disabled={index === 0} onClick={() => {
                        const next = [...selectedSeats]; [next[index - 1], next[index]] = [next[index], next[index - 1]];
                        update({ seat_keyword: next.join("，") });
                      }}>↑</button>
                      <button type="button" aria-label={`下移席别 ${seat}`} disabled={index === selectedSeats.length - 1} onClick={() => {
                        const next = [...selectedSeats]; [next[index + 1], next[index]] = [next[index], next[index + 1]];
                        update({ seat_keyword: next.join("，") });
                      }}>↓</button>
                    </span>)}
                  </span> : null}
                </div>
              </div>

              <div className="trip-subsection wizard-pane wizard-pane-2">
                <div className="trip-field">
                  <div className="trip-subsection-head">
                    <span className="trip-field-label-with-help">乘客
                      <Hint text="自动交易仅支持成人票：官方乘车人列表不显示本人票种，读取时默认按成人；下单时仍在官方页面回读票种，不是成人票时不会提交。学生、儿童票请在官网办理。" /></span>
                    <Button size="small" className="trip-station-refresh" icon={<UserRoundSearch size={13} />}
                      disabled={readingPassengers || !!busy || !!passengerBlock}
                      aria-busy={readingPassengers} onClick={() => void readPassengers()}>
                      {readingPassengers ? "正在读取官方乘客…" : "从官方页面读取乘客"}
                    </Button>
                  </div>
                  <div className="passenger-box">
                    <div className="passenger-strip">
                      {passengerNames.map((name, index) => (
                        <span className="passenger-tag" key={`${name}-${index}`}>
                          {name}
                          <button
                            aria-label={`移除乘客 ${name}`}
                            onClick={() => removePassenger(index)}
                            type="button"
                          >
                            <X size={12} />
                          </button>
                        </span>
                      ))}
                      <span className="passenger-add">
                        <Input
                          aria-label="添加乘客"
                          placeholder="输入乘车人姓名"
                          value={passengerDraft}
                          onChange={(event) =>
                            setPassengerDraft(event.target.value)
                          }
                          onKeyDown={(event) => {
                            if (event.key === "Enter") {
                              event.preventDefault();
                              addPassenger();
                            }
                          }}
                        />
                        <Button type="text" aria-label="添加乘客" icon={<Plus size={14} />} onClick={addPassenger}>
                          添加乘客
                        </Button>
                      </span>
                    </div>
                  </div>
                  {passengerError ? <small className="trip-date-hint is-danger" role="alert">{passengerError}</small> : null}
                  {passengerBlock ? <small className="field-help">{passengerBlock}</small> : null}
                  {passengerCandidates?.warning ? <small className="field-help" role="status">{passengerCandidates.warning}</small> : null}
                  {passengerCandidates?.items.length ? <div className="trip-route-choices" aria-label="官方页面乘客候选">
                    {passengerCandidates.items.map((candidate, index) => <button type="button" key={`${candidate.name}-${candidate.identity_hint}-${index}`}
                      disabled={candidate.ambiguous || candidate.ticket_type !== "adult" || passengerNames.includes(candidate.name)}
                      onClick={() => addCandidate(candidate)}>{candidate.name} · {candidate.identity_hint || "证件摘要未提供"} · {
                        candidate.ambiguous ? "同名需人工核对" : candidate.ticket_type === "adult" ? (candidate.default_adult ? "默认成人" : "成人") : candidate.ticket_type === "unknown" ? "列表未标票种，可手动填写姓名后核对" : "票种不支持自动交易"
                      }</button>)}
                  </div> : null}
                </div>
              </div>
            </div>
          </section>

          <div className="trip-strategy-sections wizard-pane wizard-pane-3">
            <AutomationSection config={config} update={update} runCommand={runCommand} confirm={confirm}
              busy={busy} />
            {needsSpecificSeat ? <div className="trip-choice-correction">
              <Button size="small" aria-expanded={editingChoices} onClick={() => setEditingChoices(!editingChoices)}>
                {editingChoices ? "收起车次、席别和乘客" : "修改车次、席别和乘客"}
              </Button>
            </div> : null}
            <TimerSettings config={config} update={update} windowDays={windowDays} />
            <PreferenceSection
              id="trip-query"
              title="查询策略"
              icon={SlidersHorizontal}
              active={customized}
              description={`${PRIORITIES[priority].label} · 每 ${config.interval} 秒`}
            >
              <div className="trip-form-row trip-form-row--split">
                <div className="trip-field">
                  <span className="trip-field-label-with-help">
                    优先级
                    <Hint text="速度优先缩短查询等待，适合起售时刻；成功率优先查询更稳、等待更长，适合长时间监控。选择后会套用推荐参数。" />
                  </span>
                  <SegmentedControl
                    ariaLabel="优先级"
                    options={["速度优先", "成功率优先"] as const}
                    value={PRIORITIES[priority].label}
                    onChange={handlePriorityChange}
                  />
                  {customized ? <small className="field-help">已自定义 · 重新选择优先级可恢复推荐参数</small> : null}
                </div>
                <label className="trip-field">
                  <span>座位偏好</span>
                  <Select
                    aria-label="座位偏好"
                    className="trip-select"
                    options={["无偏好", "靠窗优先", "靠过道优先"].map(
                      (value) => ({ value, label: value }),
                    )}
                    value={config.seat_prefer}
                    onChange={(value) => update({ seat_prefer: value })}
                  />
                </label>
              </div>
              <div className="trip-form-row trip-form-row--quad">
                <div className="trip-field">
                  <span>查询间隔</span>
                  <NumberStepper
                    ariaLabel="查询间隔"
                    decimals={1}
                    max={60}
                    min={config.smart_rate ? REQUEST_MODES[requestMode].min_interval : 1}
                    step={0.5}
                    suffix="秒"
                    value={config.interval}
                    onChange={(value) => update({ interval: value })}
                  />
                </div>
                <div className="trip-field">
                  <span>超时时间</span>
                  <NumberStepper
                    ariaLabel="超时时间"
                    max={120}
                    min={5}
                    step={1}
                    suffix="秒"
                    value={config.query_timeout}
                    onChange={(value) => update({ query_timeout: value })}
                  />
                </div>
                <div className="trip-field">
                  <span className="trip-field-label-with-help">
                    随机延迟
                    <Hint label="随机延迟" text={preview.detail} />
                  </span>
                  <div className="trip-readonly-pill">
                    {preview.label} 秒
                  </div>
                </div>
                <div className="trip-field">
                  <span className="trip-field-label-with-help">
                    请求模式
                    <Hint text="查询间隔与超时的预设。快速、均衡、保守依次放缓节奏，查询更稳。" />
                  </span>
                  <Select
                    aria-label="请求模式"
                    className="trip-select"
                    options={(Object.keys(REQUEST_MODES) as RequestMode[])
                      .filter((mode) => mode !== "legacy" || requestMode === "legacy")
                      .map((mode) => ({ value: mode, label: REQUEST_MODES[mode].label }))}
                    value={requestMode}
                    onChange={(value) =>
                      handleRequestModeChange(value as RequestMode)
                    }
                  />
                </div>
              </div>
              <div className="trip-query-switches">
                <span className="switch-row">
                  <span className="switch-row-label">
                    <span>保持会话</span>
                    <Hint text="定期检查登录状态，临近起售时暂停检查。登录失效后仍需重新登录。" />
                  </span>
                  <Switch
                    aria-label="保持会话"
                    checked={config.keep_alive}
                    onChange={(checked) => update({ keep_alive: checked })}
                  />
                </span>
                <span className="switch-row">
                  <span className="switch-row-label">
                    <span>智能轮询</span>
                    <Hint text="遇到超时或限频时自动放慢查询，不影响首次查询。" />
                  </span>
                  <Switch
                    aria-label="智能轮询"
                    checked={config.smart_rate}
                    onChange={(checked) => update({ smart_rate: checked })}
                  />
                </span>
              </div>
            </PreferenceSection>
          </div>
          <section className="trip-review wizard-pane wizard-pane-4" aria-labelledby="trip-review-title">
            <div className="trip-review-heading">
              <span className="section-icon-badge is-primary"><ClipboardCheck size={18} /></span>
              <div><h2 id="trip-review-title">核对这次行程</h2><p>开始监控时会自动保存这次行程。</p></div>
            </div>
            <div className="trip-review-grid">
              <article><span>路线</span><strong>{config.from_station_cn || "未填写"} → {config.to_station_cn || "未填写"}</strong><small>{config.date || "未选择日期"}{dateRange !== "单日" ? ` · ${dateRange}` : ""}</small></article>
              <article><span>车次与席别</span><strong>{selectedTrains.length ? selectedTrains.join("、") : "全部车次"}</strong><small>{selectedSeats.length ? selectedSeats.join("、") : "不限席别"}</small></article>
              <article><span>乘车人</span><strong>{passengerNames.length ? passengerNames.join("、") : "未添加乘车人"}</strong><small>{passengerNames.length ? `${passengerNames.length} 位` : "仅查询时可不填"}</small></article>
              <article><span>自动化</span><strong>{[config.auto_submit ? "有票自动提交" : "", config.auto_alternate ? "无票自动候补" : ""].filter(Boolean).join(" → ") || "仅查询与提醒"}</strong><small>{config.timer_enabled ? "定时开始" : "立即开始"} · 每 {config.interval} 秒查询</small></article>
            </div>
            {automationIssue ? <Alert type="warning" showIcon message="还不能开始监控" description={automationIssue} /> : null}
            {queryBlock ? <Alert type="info" showIcon message={queryBlock} /> : null}
          </section>
        </fieldset>
        </ConfigProvider>
        <footer className="trip-setup-footer">
          {queryBlock ? <small className="trip-setup-footer-hint" role="status">{queryBlock}</small>
            : <div className="trip-footer-summary" aria-hidden="true">
              <span>{config.from_station_cn.trim() || "未设出发站"} → {config.to_station_cn.trim() || "未设到达站"}</span>
              <i>·</i>
              <span className="mono">{config.date || "未设日期"}</span>
              {dateRange !== "单日" ? <small>{dateRange}</small> : null}
              <i>·</i>
              <span>{passengerNames.length ? `${passengerNames.length} 位乘车人` : "未添加乘车人"}</span>
            </div>}
          {stepIssue ? <small className="trip-wizard-issue" role="status">{stepIssue}
            {step > 1 && routeIssue ? <Button size="small" type="link" onClick={() => goToStep(1)}>修改路线与日期</Button> : null}
          </small> : null}
          <div className="trip-footer-actions">
            {step > 1 ? <Button icon={<ChevronLeft size={15} />} onClick={() => goToStep(step - 1)}>上一步</Button> : null}

            {step < 4 ? <Button type="primary" icon={<ChevronRight size={15} />} disabled={starting || forwardBlocked(step + 1)}
              onClick={() => goToStep(step + 1)}>下一步</Button> : null}

            <Button
              className="trip-step-4-action"
              icon={<BarChart3 size={15} />}
              loading={busy === "analyzeQuery"}
              disabled={!!queryBlock}
              onClick={() => void queryTrains()}
            >
              查询余票
            </Button>
            <Button
              className="trip-step-4-action"
              type="primary"
              icon={<Play size={15} />}
              loading={starting || busy === "startMonitor"}
              disabled={!tripInitialized || !!busy || !!queryBlock || !!automationIssue || !!routeIssue}
              onClick={() => void startMonitoring()}
            >
              保存并开始监控
            </Button>
          </div>
        </footer>
      </section>
    </div>
  );
}

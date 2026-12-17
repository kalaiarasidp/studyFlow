import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../hooks/useAuth';
import availabilityService from '../services/availabilityService';

const DAYS = [
  { dayOfWeek: 1, name: 'Monday', short: 'MON' },
  { dayOfWeek: 2, name: 'Tuesday', short: 'TUE' },
  { dayOfWeek: 3, name: 'Wednesday', short: 'WED' },
  { dayOfWeek: 4, name: 'Thursday', short: 'THU' },
  { dayOfWeek: 5, name: 'Friday', short: 'FRI' },
  { dayOfWeek: 6, name: 'Saturday', short: 'SAT' },
  { dayOfWeek: 0, name: 'Sunday', short: 'SUN' },
];

const DEFAULT_PREFERENCES = {
  maxDailyStudyMinutes: 240,
  preferredSessionMinutes: 50,
  minSessionMinutes: 20,
  breakMinutes: 10,
};

let nextRowId = 1;
const makeRowId = () => `win-${nextRowId++}`;

function parseTimeToMinutes(value) {
  if (typeof value !== 'string') return null;
  if (value === '24:00') return 1440;
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

function minutesToTime(totalMinutes) {
  const clamped = Math.max(0, Math.min(totalMinutes, 1439));
  const h = String(Math.floor(clamped / 60)).padStart(2, '0');
  const m = String(clamped % 60).padStart(2, '0');
  return `${h}:${m}`;
}

function formatHours(totalMinutes) {
  const hours = totalMinutes / 60;
  const rounded = Number.isInteger(hours) ? String(hours) : hours.toFixed(1);
  return `${rounded} hr${hours === 1 ? '' : 's'}`;
}

function groupSlotsByDay(slots = []) {
  const grouped = { 0: [], 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };
  for (const slot of slots) {
    if (grouped[slot.dayOfWeek]) {
      grouped[slot.dayOfWeek].push({
        id: makeRowId(),
        startTime: slot.startTime,
        endTime: slot.endTime,
      });
    }
  }
  return grouped;
}

function suggestNextWindow(existingRows, minSessionMinutes) {
  const minDur = Math.max(Number(minSessionMinutes) || 20, 60);
  if (existingRows.length === 0) {
    return {
      id: makeRowId(),
      startTime: '09:00',
      endTime: minutesToTime(Math.min(9 * 60 + Math.max(120, minDur), 23 * 60 + 59)),
    };
  }

  const validEnds = existingRows
    .map((r) => parseTimeToMinutes(r.endTime))
    .filter((m) => m !== null);
  const latestEnd = validEnds.length ? Math.max(...validEnds) : 9 * 60;
  const start = Math.min(latestEnd + 60, 22 * 60);
  const end = Math.min(start + Math.max(120, minDur), 23 * 60 + 59);

  if (end - start < (Number(minSessionMinutes) || 20)) {
    return { id: makeRowId(), startTime: '09:00', endTime: '11:00' };
  }
  return { id: makeRowId(), startTime: minutesToTime(start), endTime: minutesToTime(end) };
}

function validateForm(windowsByDay, preferences) {
  const prefErrors = {};
  const maxDaily = Number(preferences.maxDailyStudyMinutes);
  const preferred = Number(preferences.preferredSessionMinutes);
  const minSession = Number(preferences.minSessionMinutes);
  const breakMins = Number(preferences.breakMinutes);

  if (!Number.isInteger(maxDaily) || maxDaily < 30) {
    prefErrors.maxDailyStudyMinutes = 'Must be an integer of at least 30 minutes';
  }
  if (!Number.isInteger(preferred) || preferred < 10) {
    prefErrors.preferredSessionMinutes = 'Must be an integer of at least 10 minutes';
  }
  if (!Number.isInteger(minSession) || minSession < 5) {
    prefErrors.minSessionMinutes = 'Must be an integer of at least 5 minutes';
  } else if (minSession > Math.min(preferred, Number(preferences.maxDailyStudyMinutes))) {
    prefErrors.minSessionMinutes = 'Cannot exceed the preferred length or daily limit';
  }
  if (!Number.isInteger(breakMins) || breakMins < 0) {
    prefErrors.breakMinutes = 'Must be a non-negative integer';
  }

  const effectiveMinSession = Number.isInteger(minSession) && minSession >= 5 ? minSession : 20;
  const windowErrors = {};
  const summaryMessages = [];

  for (const { dayOfWeek, name } of DAYS) {
    const rows = windowsByDay[dayOfWeek] ?? [];
    const parsed = [];

    for (const row of rows) {
      const startMin = parseTimeToMinutes(row.startTime);
      const endMin = parseTimeToMinutes(row.endTime);

      if (startMin === null || endMin === null) {
        const msg = `${name}: Enter valid HH:mm start and end times`;
        windowErrors[row.id] = 'Enter valid start and end times';
        summaryMessages.push(msg);
        continue;
      }

      if (startMin >= endMin) {
        const msg = `${name} (${row.startTime}–${row.endTime}): Start time must be before end time`;
        windowErrors[row.id] = 'Start time must be before end time';
        summaryMessages.push(msg);
        continue;
      }

      const duration = endMin - startMin;
      if (duration < effectiveMinSession) {
        const msg = `${name} (${row.startTime}–${row.endTime}): Window (${duration} min) must be at least ${effectiveMinSession} min`;
        windowErrors[row.id] = `Must be at least ${effectiveMinSession} min (currently ${duration} min)`;
        summaryMessages.push(msg);
        continue;
      }

      parsed.push({ ...row, startMin, endMin });
    }

    parsed.sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);
    for (let i = 1; i < parsed.length; i += 1) {
      const prev = parsed[i - 1];
      const curr = parsed[i];
      if (curr.startMin < prev.endMin) {
        const msg = `Overlapping windows on ${name}: ${prev.startTime}–${prev.endTime} overlaps with ${curr.startTime}–${curr.endTime}`;
        windowErrors[curr.id] = `Overlaps with ${prev.startTime}–${prev.endTime}`;
        if (!windowErrors[prev.id]) {
          windowErrors[prev.id] = `Overlaps with ${curr.startTime}–${curr.endTime}`;
        }
        summaryMessages.push(msg);
      }
    }
  }

  return {
    prefErrors,
    windowErrors,
    summaryMessages,
    isValid: Object.keys(prefErrors).length === 0 && summaryMessages.length === 0,
  };
}

export default function Availability() {
  const { user, updateUser } = useAuth();

  const [windowsByDay, setWindowsByDay] = useState(() =>
    groupSlotsByDay(user?.availability ?? [])
  );
  const [preferences, setPreferences] = useState(() => ({
    maxDailyStudyMinutes: user?.preferences?.maxDailyStudyMinutes ?? DEFAULT_PREFERENCES.maxDailyStudyMinutes,
    preferredSessionMinutes: user?.preferences?.preferredSessionMinutes ?? DEFAULT_PREFERENCES.preferredSessionMinutes,
    minSessionMinutes: user?.preferences?.minSessionMinutes ?? DEFAULT_PREFERENCES.minSessionMinutes,
    breakMinutes: user?.preferences?.breakMinutes ?? DEFAULT_PREFERENCES.breakMinutes,
  }));

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [apiError, setApiError] = useState('');
  const [errorList, setErrorList] = useState([]);
  const [successMsg, setSuccessMsg] = useState('');
  const [showValidation, setShowValidation] = useState(false);

  useEffect(() => {
    let active = true;
    availabilityService
      .get()
      .then((data) => {
        if (!active) return;
        setWindowsByDay(groupSlotsByDay(data.availability ?? []));
        if (data.preferences) {
          setPreferences({
            maxDailyStudyMinutes: data.preferences.maxDailyStudyMinutes ?? DEFAULT_PREFERENCES.maxDailyStudyMinutes,
            preferredSessionMinutes: data.preferences.preferredSessionMinutes ?? DEFAULT_PREFERENCES.preferredSessionMinutes,
            minSessionMinutes: data.preferences.minSessionMinutes ?? DEFAULT_PREFERENCES.minSessionMinutes,
            breakMinutes: data.preferences.breakMinutes ?? DEFAULT_PREFERENCES.breakMinutes,
          });
        }
      })
      .catch((err) => {
        if (!active) return;
        setApiError(err.response?.data?.message ?? 'Failed to load availability');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const validation = useMemo(
    () => validateForm(windowsByDay, preferences),
    [windowsByDay, preferences]
  );

  const totals = useMemo(() => {
    const byDay = {};
    let weeklyMinutes = 0;
    let totalWindows = 0;

    for (const { dayOfWeek } of DAYS) {
      const rows = windowsByDay[dayOfWeek] ?? [];
      totalWindows += rows.length;
      let dayMinutes = 0;
      for (const row of rows) {
        const startMin = parseTimeToMinutes(row.startTime);
        const endMin = parseTimeToMinutes(row.endTime);
        if (startMin !== null && endMin !== null && endMin > startMin) {
          dayMinutes += endMin - startMin;
        }
      }
      byDay[dayOfWeek] = dayMinutes;
      weeklyMinutes += dayMinutes;
    }

    return { byDay, weeklyMinutes, totalWindows };
  }, [windowsByDay]);

  const clearFeedback = () => {
    setApiError('');
    setErrorList([]);
    setSuccessMsg('');
  };

  const addWindow = (dayOfWeek) => {
    clearFeedback();
    setWindowsByDay((prev) => {
      const current = prev[dayOfWeek] ?? [];
      return {
        ...prev,
        [dayOfWeek]: [...current, suggestNextWindow(current, preferences.minSessionMinutes)],
      };
    });
  };

  const removeWindow = (dayOfWeek, id) => {
    clearFeedback();
    setWindowsByDay((prev) => ({
      ...prev,
      [dayOfWeek]: (prev[dayOfWeek] ?? []).filter((w) => w.id !== id),
    }));
  };

  const updateWindowField = (dayOfWeek, id, field, value) => {
    clearFeedback();
    setWindowsByDay((prev) => ({
      ...prev,
      [dayOfWeek]: (prev[dayOfWeek] ?? []).map((w) =>
        w.id === id ? { ...w, [field]: value } : w
      ),
    }));
  };

  const applyWeekdayTemplate = () => {
    clearFeedback();
    setWindowsByDay((prev) => {
      const next = { ...prev };
      for (const dow of [1, 2, 3, 4, 5]) {
        next[dow] = [
          { id: makeRowId(), startTime: '09:00', endTime: '12:00' },
          { id: makeRowId(), startTime: '18:00', endTime: '20:00' },
        ];
      }
      return next;
    });
  };

  const updatePreference = (key) => (e) => {
    clearFeedback();
    const raw = e.target.value;
    setPreferences((prev) => ({
      ...prev,
      [key]: raw === '' ? '' : Number(raw),
    }));
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setShowValidation(true);
    clearFeedback();

    if (!validation.isValid) {
      setApiError('Please fix the highlighted issues before saving.');
      setErrorList(validation.summaryMessages);
      return;
    }

    const payloadSlots = DAYS.flatMap(({ dayOfWeek }) =>
      (windowsByDay[dayOfWeek] ?? []).map(({ startTime, endTime }) => ({
        dayOfWeek,
        startTime,
        endTime,
      }))
    );

    const payloadPreferences = {
      maxDailyStudyMinutes: Number(preferences.maxDailyStudyMinutes),
      preferredSessionMinutes: Number(preferences.preferredSessionMinutes),
      minSessionMinutes: Number(preferences.minSessionMinutes),
      breakMinutes: Number(preferences.breakMinutes),
    };

    setSaving(true);
    try {
      const data = await availabilityService.update({
        availability: payloadSlots,
        preferences: payloadPreferences,
      });

      setWindowsByDay(groupSlotsByDay(data.availability ?? []));
      if (data.preferences) {
        setPreferences({
          maxDailyStudyMinutes: data.preferences.maxDailyStudyMinutes,
          preferredSessionMinutes: data.preferences.preferredSessionMinutes,
          minSessionMinutes: data.preferences.minSessionMinutes,
          breakMinutes: data.preferences.breakMinutes,
        });
      }
      if (data.user) {
        updateUser(data.user);
      }
      setShowValidation(false);
      setSuccessMsg('Study availability saved and your schedule has been refreshed.');
    } catch (err) {
      const serverMsg = err.response?.data?.message ?? 'Failed to save availability';
      const serverErrors = (err.response?.data?.errors ?? []).map((item) => item.msg).filter(Boolean);
      setApiError(serverMsg);
      if (serverErrors.length > 1) {
        setErrorList(serverErrors);
      }
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="h-10 w-64 bg-slate-200 dark:bg-white/[0.05] rounded-xl animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 h-[540px] sf-card animate-pulse" />
          <div className="h-[440px] sf-card animate-pulse" />
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSave} className="max-w-6xl mx-auto space-y-6">
      {/* Header + Weekly Summary */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            Study Availability
          </h2>
          <p className="text-slate-500 dark:text-slate-400 text-sm mt-0.5">
            Define when you&apos;re free each week and tune how the EDF engine sizes your sessions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 self-start sm:self-auto">
          <button
            type="button"
            onClick={applyWeekdayTemplate}
            className="btn-secondary text-xs py-2.5"
          >
            Fill Mon–Fri Preset
          </button>
          <div className="sf-card px-4 py-2 text-right">
            <p className="text-[10px] text-slate-500 dark:text-slate-400 uppercase tracking-wider font-bold">
              Weekly Total
            </p>
            <p className="text-lg font-bold text-teal-700 dark:text-teal-300 sf-mono">
              {formatHours(totals.weeklyMinutes)}
            </p>
          </div>
          <button type="submit" disabled={saving} className="btn-primary px-5 py-3 shrink-0">
            {saving ? 'Saving…' : 'Save Availability'}
          </button>
        </div>
      </div>

      {/* Feedback Banners */}
      {successMsg && (
        <div className="bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-300 text-sm rounded-xl px-4 py-3 font-medium">
          {successMsg}
        </div>
      )}

      {apiError && (
        <div className="bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-800 dark:text-rose-300 text-sm rounded-xl px-4 py-3 space-y-1">
          <p className="font-semibold">{apiError}</p>
          {errorList.length > 0 && (
            <ul className="list-disc list-inside text-xs space-y-0.5">
              {errorList.map((msg, idx) => (
                <li key={idx}>{msg}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* 7-day capacity bar */}
      <div className="sf-card p-4">
        <div className="grid grid-cols-7 gap-2 sm:gap-3">
          {DAYS.map(({ dayOfWeek, short }) => {
            const mins = totals.byDay[dayOfWeek] ?? 0;
            const cap = Math.max(Number(preferences.maxDailyStudyMinutes) || 240, 60);
            const pct = Math.min(100, Math.round((mins / Math.max(cap, 480)) * 100));
            return (
              <div key={dayOfWeek} className="sf-subcard px-2.5 py-2 text-center space-y-1.5">
                <p className="text-[10px] font-bold tracking-wider text-slate-500 dark:text-slate-400">{short}</p>
                <div className="h-1.5 rounded-full bg-slate-200 dark:bg-white/[0.08] overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      mins > 0 ? 'bg-gradient-to-r from-teal-500 to-cyan-500' : ''
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <p className="text-[11px] font-semibold text-slate-800 dark:text-slate-200 sf-mono">
                  {formatHours(mins)}
                </p>
              </div>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {/* Weekly Time-Window Editor */}
        <section className="lg:col-span-2 sf-card divide-y divide-slate-200/80 dark:divide-white/[0.06]">
          <div className="px-6 py-4 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white tracking-tight">
                Weekly Time Windows
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {totals.totalWindows} window{totals.totalWindows === 1 ? '' : 's'} configured across the week
              </p>
            </div>
          </div>

          {DAYS.map(({ dayOfWeek, name, short }) => {
            const rows = windowsByDay[dayOfWeek] ?? [];
            const dayMinutes = totals.byDay[dayOfWeek] ?? 0;
            const maxDaily = Number(preferences.maxDailyStudyMinutes) || 0;
            const exceedsDailyCap = maxDaily > 0 && dayMinutes > maxDaily;

            return (
              <div key={dayOfWeek} className="px-6 py-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <span className="w-10 text-center text-[11px] font-bold py-1 rounded-lg bg-slate-100 dark:bg-white/[0.06] border border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-300">
                      {short}
                    </span>
                    <span className="text-sm font-bold text-slate-900 dark:text-white w-24">{name}</span>
                    <span
                      className={`text-xs font-semibold px-2.5 py-0.5 rounded-full sf-mono ${
                        dayMinutes > 0
                          ? 'bg-teal-50 dark:bg-teal-500/15 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-500/30'
                          : 'bg-slate-100 dark:bg-white/[0.04] text-slate-400 dark:text-slate-500 border border-slate-200 dark:border-white/[0.06]'
                      }`}
                    >
                      {formatHours(dayMinutes)}
                    </span>
                    {exceedsDailyCap && (
                      <span className="text-[11px] font-medium text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/25 px-2 py-0.5 rounded-full">
                        Capped at {formatHours(maxDaily)}/day
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => addWindow(dayOfWeek)}
                    className="text-xs font-semibold text-teal-700 dark:text-teal-300 hover:text-teal-900 dark:hover:text-white bg-teal-50 dark:bg-teal-500/15 hover:bg-teal-100 dark:hover:bg-teal-500/25 border border-teal-200 dark:border-teal-500/30 px-3 py-1.5 rounded-xl transition cursor-pointer"
                  >
                    + Add window
                  </button>
                </div>

                {rows.length === 0 ? (
                  <p className="text-xs text-slate-400 dark:text-slate-500 pl-13">
                    No study windows set for {name}.
                  </p>
                ) : (
                  <div className="space-y-2 pl-0 sm:pl-13">
                    {rows.map((row) => {
                      const err = validation.windowErrors[row.id];
                      const showErr = Boolean(err);
                      const startMin = parseTimeToMinutes(row.startTime);
                      const endMin = parseTimeToMinutes(row.endTime);
                      const rowDuration =
                        startMin !== null && endMin !== null && endMin > startMin
                          ? endMin - startMin
                          : 0;

                      return (
                        <div key={row.id} className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2 sf-subcard p-2">
                            <input
                              type="time"
                              aria-label={`${name} start time`}
                              value={row.startTime}
                              onChange={(e) =>
                                updateWindowField(dayOfWeek, row.id, 'startTime', e.target.value)
                              }
                              className={`bg-white dark:bg-[#0b111e] border rounded-lg px-3 py-1.5 text-slate-900 dark:text-white text-sm sf-mono focus:outline-none focus:ring-2 focus:ring-teal-500/30 ${
                                showErr ? 'border-rose-500' : 'border-slate-300 dark:border-white/[0.12]'
                              }`}
                            />
                            <span className="text-slate-400 text-xs">→</span>
                            <input
                              type="time"
                              aria-label={`${name} end time`}
                              value={row.endTime}
                              onChange={(e) =>
                                updateWindowField(dayOfWeek, row.id, 'endTime', e.target.value)
                              }
                              className={`bg-white dark:bg-[#0b111e] border rounded-lg px-3 py-1.5 text-slate-900 dark:text-white text-sm sf-mono focus:outline-none focus:ring-2 focus:ring-teal-500/30 ${
                                showErr ? 'border-rose-500' : 'border-slate-300 dark:border-white/[0.12]'
                              }`}
                            />
                            <span className="text-xs text-teal-700 dark:text-teal-300 font-semibold sf-mono px-2">
                              {rowDuration > 0 ? formatHours(rowDuration) : '—'}
                            </span>
                            <button
                              type="button"
                              onClick={() => removeWindow(dayOfWeek, row.id)}
                              className="ml-auto text-xs font-semibold text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-300 px-2.5 py-1.5 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-500/10 transition cursor-pointer"
                            >
                              Remove
                            </button>
                          </div>
                          {showErr && <p className="text-xs text-rose-600 dark:text-rose-400">{err}</p>}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </section>

        {/* Study Session Settings */}
        <aside className="sf-card p-6 space-y-5 lg:sticky lg:top-24">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white tracking-tight">
              Session Constraints
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Controls how the scheduler splits availability windows into study blocks.
            </p>
          </div>

          <SettingInput
            label="Max daily study (minutes)"
            hint={
              Number(preferences.maxDailyStudyMinutes) >= 30
                ? `Caps daily study at ${formatHours(Number(preferences.maxDailyStudyMinutes))}/day`
                : 'Minimum 30 minutes'
            }
            min={30}
            value={preferences.maxDailyStudyMinutes}
            onChange={updatePreference('maxDailyStudyMinutes')}
            error={showValidation ? validation.prefErrors.maxDailyStudyMinutes : undefined}
          />

          <SettingInput
            label="Preferred session (minutes)"
            hint="Target duration per block (min 10)"
            min={10}
            value={preferences.preferredSessionMinutes}
            onChange={updatePreference('preferredSessionMinutes')}
            error={showValidation ? validation.prefErrors.preferredSessionMinutes : undefined}
          />

          <SettingInput
            label="Minimum session (minutes)"
            hint="Shortest usable block (min 5)"
            min={5}
            value={preferences.minSessionMinutes}
            onChange={updatePreference('minSessionMinutes')}
            error={showValidation ? validation.prefErrors.minSessionMinutes : undefined}
          />

          <SettingInput
            label="Break between sessions (minutes)"
            hint="Rest buffer between consecutive blocks (min 0)"
            min={0}
            value={preferences.breakMinutes}
            onChange={updatePreference('breakMinutes')}
            error={showValidation ? validation.prefErrors.breakMinutes : undefined}
          />
        </aside>
      </div>
    </form>
  );
}

function SettingInput({ label, hint, min, value, onChange, error }) {
  return (
    <div className="space-y-1.5">
      <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
        {label}
      </label>
      <input
        type="number"
        min={min}
        value={value}
        onChange={onChange}
        className={`sf-input sf-mono ${error ? 'border-rose-500' : ''}`}
      />
      {error ? (
        <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>
      ) : (
        <p className="text-[11px] text-slate-400 dark:text-slate-500">{hint}</p>
      )}
    </div>
  );
}

window.__ModuleLoader__.load({
  id: 'dsh-openrouter-quota',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useRef, useCallback } = React;

    const API = 'openrouter-quota';
    /** Shared by the sidebar entry and the main panel it opens. */
    const PANEL_ID = 'openrouter-quota';
    const TITLE = 'OpenRouter 额度';

    const T = {
      bar: 'var(--dsw-alias-bg-layer-2)',
      layer1: 'var(--dsw-alias-bg-layer-1)',
      layer2: 'var(--dsw-alias-bg-layer-2)',
      border: 'var(--dsw-alias-border-l1)',
      strongBorder: 'var(--dsw-alias-border-l2)',
      primary: 'var(--dsw-alias-label-primary)',
      secondary: 'var(--dsw-alias-label-secondary)',
      tertiary: 'var(--dsw-alias-label-tertiary)',
      caption: 'var(--dsw-alias-label-caption)',
      error: 'var(--dsw-alias-state-error-primary)',
      warn: 'var(--dsw-alias-state-warn-primary)',
      success: 'var(--dsw-alias-state-success-primary)',
      brand: 'var(--dsw-alias-brand-primary)',
      inputBg: 'var(--dsw-alias-bg-layer-2)',
    };

    const CARD = { border: '1px solid ' + T.border, borderRadius: 12, background: T.layer1, padding: '16px 18px' };
    const LABEL = { fontSize: 11, color: T.tertiary, letterSpacing: 0.6, textTransform: 'uppercase' };

    function fmtUsd(value) {
      if (value === null || value === undefined) return '—';
      const abs = Math.abs(value);
      const digits = abs >= 100 ? 0 : abs >= 10 ? 2 : abs >= 1 ? 2 : 4;
      return '$' + value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
    }

    function fmtPct(value) {
      if (value === null || value === undefined || !Number.isFinite(value)) return '—';
      return (Math.round(value * 10) / 10) + '%';
    }

    function fmtDays(value) {
      if (value === null || value === undefined || !Number.isFinite(value)) return '—';
      if (value > 3650) return '10 年以上';
      if (value >= 365) return (value / 365).toFixed(1) + ' 年';
      if (value >= 60) return Math.round(value) + ' 天';
      if (value >= 10) return value.toFixed(0) + ' 天';
      return (Math.round(value * 10) / 10) + ' 天';
    }

    function fmtDate(iso) {
      if (!iso) return null;
      return iso.slice(0, 10);
    }

    function todayUtc() {
      return new Date().toISOString().slice(0, 10);
    }

    function fmtInt(value) {
      if (value === null || value === undefined || !Number.isFinite(value)) return '—';
      return Math.round(value).toLocaleString('en-US');
    }

    /** Hours as "3.4 小时" / "18 分钟". */
    function fmtHours(value) {
      if (value === null || value === undefined || !Number.isFinite(value)) return '—';
      if (value >= 24) return fmtDays(value / 24);
      if (value >= 1) return (Math.round(value * 10) / 10) + ' 小时';
      return Math.max(1, Math.round(value * 60)) + ' 分钟';
    }

    /**
     * Free-model day cap (`free_model_daily_requests`): the cap resets at UTC
     * midnight, so the useful forecast is "does today's request rate run it out
     * before the reset, and when".
     */
    function computeFreeQuota(free) {
      if (!free || typeof free.limit !== 'number' || free.limit <= 0) return null;
      const limit = free.limit;
      const used = typeof free.used === 'number' ? free.used : null;
      const remaining = typeof free.remaining === 'number' ? Math.max(0, free.remaining)
        : used !== null ? Math.max(0, limit - used) : null;
      const now = new Date();
      const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
      const elapsedHours = Math.max(1 / 60, (now.getTime() - midnight) / 3600000);
      const hoursLeftToday = Math.max(0, 24 - elapsedHours);
      const perHour = used !== null ? used / elapsedHours : null;
      const hoursToCap = perHour !== null && perHour > 0 && remaining !== null ? remaining / perHour : null;
      const willExhaust = hoursToCap !== null && hoursToCap < hoursLeftToday;
      const exhaustAt = willExhaust ? new Date(now.getTime() + hoursToCap * 3600000) : null;
      const pctUsed = used !== null ? Math.max(0, Math.min(100, (used / limit) * 100)) : null;
      return {
        limit, used, remaining, perHour, hoursLeftToday, hoursToCap, willExhaust, exhaustAt, pctUsed,
        clock: exhaustAt ? exhaustAt.toISOString().slice(11, 16) : null,
        predictedToday: perHour !== null ? used + perHour * hoursLeftToday : null,
      };
    }

    function lastNDays(n) {
      const days = [];
      const now = new Date();
      for (let i = n - 1; i >= 0; i--) {
        const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i));
        days.push(d.toISOString().slice(0, 10));
      }
      return days;
    }

    function computeBurn(key, credits, activity) {
      const daily = activity && Array.isArray(activity.daily) ? activity.daily : [];
      const today = todayUtc();
      const completed = daily.filter((d) => d.date < today);
      const last7 = completed.slice(-7);
      const avg7 = last7.length ? last7.reduce((s, d) => s + d.usage, 0) / last7.length : null;
      const todayUsage = key && typeof key.usageDaily === 'number' ? key.usageDaily : null;
      let weeklyAvg = null;
      let monthlyAvg = null;
      if (key) {
        if (typeof key.usageWeekly === 'number') weeklyAvg = key.usageWeekly / 7;
        if (typeof key.usageMonthly === 'number') monthlyAvg = key.usageMonthly / 30;
      }
      let source = null;
      let effectiveBurn = null;
      if (avg7 !== null && avg7 > 0) { effectiveBurn = avg7; source = '近 7 天日均'; }
      else if (weeklyAvg !== null && weeklyAvg > 0) { effectiveBurn = weeklyAvg; source = '本周 ÷ 7'; }
      else if (monthlyAvg !== null && monthlyAvg > 0) { effectiveBurn = monthlyAvg; source = '本月 ÷ 30'; }
      const remaining = credits && typeof credits.balance === 'number' ? credits.balance
        : key && typeof key.limitRemaining === 'number' ? key.limitRemaining : null;
      const daysLeft = effectiveBurn !== null && effectiveBurn > 0 && remaining !== null ? remaining / effectiveBurn : null;
      const exhaustDate = daysLeft !== null && Number.isFinite(daysLeft) && daysLeft < 36500
        ? new Date(Date.now() + daysLeft * 86400000).toISOString().slice(0, 10) : null;
      const diverges = effectiveBurn !== null && effectiveBurn > 0 && todayUsage !== null && todayUsage > effectiveBurn * 1.8 && todayUsage > 0.05;
      const todayDaysLeft = todayUsage !== null && todayUsage > 0 && remaining !== null ? remaining / todayUsage : null;
      return { remaining, daysLeft, exhaustDate, effectiveBurn, avg7, weeklyAvg, monthlyAvg, todayUsage, source, diverges, todayDaysLeft };
    }

    function Bar({ value, max, color, height }) {
      const pct = max && max > 0 && typeof value === 'number' ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
      return h('div', { style: { height: height || 8, borderRadius: 999, background: T.bar, overflow: 'hidden' } },
        h('div', { style: { width: pct + '%', height: '100%', background: color || T.brand, borderRadius: 999, transition: 'width .3s ease' } }));
    }

    function Stat({ label, value, sub, color, hint }) {
      return h('div', { style: CARD },
        h('div', { style: LABEL }, label),
        h('div', { style: { fontSize: 28, fontWeight: 650, color: color || T.primary, lineHeight: 1.25, marginTop: 6, letterSpacing: '-0.02em' } }, value),
        sub ? h('div', { style: { fontSize: 12, color: T.secondary, marginTop: 4 } }, sub) : null,
        hint ? h('div', { style: { fontSize: 11, color: T.caption, marginTop: 2 } }, hint) : null);
    }

    function Chart({ activity, height }) {
      const days = lastNDays(14);
      const map = new Map();
      const daily = activity && Array.isArray(activity.daily) ? activity.daily : [];
      for (const d of daily) map.set(d.date, d.usage);
      const values = days.map((d) => map.get(d) ?? 0);
      const max = Math.max(...values, 0.0001);
      const today = days[days.length - 1];
      return h('div', null,
        h('div', { style: { display: 'flex', alignItems: 'flex-end', gap: 4, height: height || 84 } },
          days.map((date, i) => {
            const v = values[i];
            const pct = v > 0 ? Math.max(4, (v / max) * 100) : 0;
            const isToday = date === today;
            return h('div', {
              key: date,
              title: date + ' · ' + fmtUsd(v),
              style: { flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', height: '100%' },
            }, h('div', { style: { height: pct + '%', minHeight: v > 0 ? 3 : 0, borderRadius: '3px 3px 0 0', background: isToday ? T.warn : T.brand, opacity: isToday ? 1 : 0.7 } }));
          })),
        h('div', { style: { display: 'flex', justifyContent: 'space-between', fontSize: 11, color: T.caption, marginTop: 8 } },
          h('span', null, days[0].slice(5)),
          h('span', null, '单日峰值 ' + fmtUsd(max)),
          h('span', null, days[days.length - 1].slice(5) + '（今天）')));
    }

    function Row({ label, value, muted, last }) {
      return h('div', {
        style: {
          display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 16,
          padding: '9px 0', borderTop: last ? 'none' : '1px solid ' + T.border, fontSize: 13,
        },
      },
        h('span', { style: { color: T.secondary } }, label),
        h('span', { style: { color: muted ? T.tertiary : T.primary, fontWeight: 500, whiteSpace: 'nowrap' } }, value));
    }

    function SettingsForm({ status, onSaved }) {
      const [apiKey, setApiKey] = useState('');
      const [managementKey, setManagementKey] = useState('');
      const [saving, setSaving] = useState(false);
      const [error, setError] = useState(null);
      async function save() {
        if (!apiKey.trim() && !managementKey.trim()) { setError('至少填一个 Key'); return; }
        setSaving(true); setError(null);
        try {
          const res = await fetch(API + '/key', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ apiKey: apiKey.trim(), managementKey: managementKey.trim() }),
          });
          const payload = await res.json().catch(() => null);
          if (!res.ok || (payload && payload.error)) throw new Error((payload && payload.error && payload.error.message) || ('HTTP ' + res.status));
          setApiKey(''); setManagementKey('');
          onSaved(payload);
        } catch (e) {
          setError(String(e && e.message ? e.message : e));
        } finally { setSaving(false); }
      }
      async function clearAll() {
        setSaving(true); setError(null);
        try {
          const res = await fetch(API + '/key', { method: 'DELETE' });
          const payload = await res.json().catch(() => null);
          if (!res.ok) throw new Error('HTTP ' + res.status);
          onSaved(payload);
        } catch (e) { setError(String(e && e.message ? e.message : e)); }
        finally { setSaving(false); }
      }
      const input = { width: '100%', boxSizing: 'border-box', padding: '9px 11px', borderRadius: 8, border: '1px solid ' + T.strongBorder, background: T.inputBg, color: T.primary, fontSize: 13, outline: 'none' };
      const label = { display: 'block', fontSize: 12, color: T.secondary, marginBottom: 6 };
      const btn = { padding: '7px 16px', borderRadius: 8, cursor: saving ? 'default' : 'pointer', fontSize: 13, fontWeight: 500 };
      return h('div', null,
        h('label', { style: label },
          '推理 Key',
          status && status.inferenceConfigured
            ? h('span', { style: { color: T.tertiary, marginLeft: 8 } }, '已配置 ' + (status.inferenceMasked || ''))
            : h('span', { style: { color: T.tertiary, marginLeft: 8 } }, 'sk-or-v1-… 读取用量与上限'),
          h('input', {
            type: 'password', value: apiKey, autoComplete: 'off', spellCheck: false,
            placeholder: '粘贴 Inference Key', onChange: (e) => setApiKey(e.target.value),
            style: { ...input, marginTop: 2 },
          })),
        h('label', { style: { ...label, marginTop: 16 } },
          'Management Key',
          status && status.managementConfigured
            ? h('span', { style: { color: T.tertiary, marginLeft: 8 } }, '已配置 ' + (status.managementMasked || ''))
            : h('span', { style: { color: T.tertiary, marginLeft: 8 } }, '可选，用来读充值余额与 30 天曲线'),
          h('input', {
            type: 'password', value: managementKey, autoComplete: 'off', spellCheck: false,
            placeholder: '粘贴 Management Key（可空）', onChange: (e) => setManagementKey(e.target.value),
            style: { ...input, marginTop: 2 },
          })),
        error ? h('div', { style: { color: T.error, fontSize: 12, marginTop: 12 } }, error) : null,
        h('div', { style: { display: 'flex', gap: 10, marginTop: 18 } },
          h('button', { onClick: save, disabled: saving, style: { ...btn, background: T.brand, color: '#fff', border: '1px solid ' + T.brand } }, saving ? '保存中…' : '保存'),
          h('button', { onClick: clearAll, disabled: saving, style: { ...btn, background: 'transparent', color: T.error, border: '1px solid ' + T.border } }, '清除全部 Key')),
        h('div', { style: { fontSize: 11, color: T.caption, marginTop: 14, lineHeight: 1.7 } },
          'Key 只写进本机 DSH 凭据库（OPENROUTER_API_KEY / OPENROUTER_MANAGEMENT_KEY），不落在插件配置里，页面本身读不到明文。'));
    }

    // ---------------------------------------------------------------------
    // Main panel page
    // ---------------------------------------------------------------------

    function QuotaPage() {
      const [status, setStatus] = useState(null);
      const [data, setData] = useState(null);
      const [error, setError] = useState(null);
      const [loading, setLoading] = useState(true);
      const [showSettings, setShowSettings] = useState(false);
      const aliveRef = useRef(true);

      const load = useCallback(async () => {
        try {
          const [statusRes, overviewRes] = await Promise.all([
            fetch(API + '/status').then((r) => r.json()).catch(() => null),
            fetch(API + '/overview').then((r) => r.json()).catch((e) => ({ error: { message: String(e) } })),
          ]);
          if (!aliveRef.current) return;
          setStatus(statusRes);
          if (overviewRes && overviewRes.error) {
            setError(overviewRes.error.message || '加载失败');
            setData(null);
          } else {
            setError(null);
            setData(overviewRes);
          }
        } catch (e) {
          if (aliveRef.current) setError(String(e && e.message ? e.message : e));
        } finally {
          if (aliveRef.current) { setLoading(false); }
        }
      }, []);

      useEffect(() => {
        aliveRef.current = true;
        load();
        const timer = setInterval(load, 60000);
        return () => { aliveRef.current = false; clearInterval(timer); };
      }, [load]);

      // A page with no key yet opens straight into the form.
      useEffect(() => {
        if (status && !status.inferenceConfigured && !status.managementConfigured) setShowSettings(true);
      }, [status]);

      const configured = status && (status.inferenceConfigured || status.managementConfigured);
      const key = data && data.key ? data.key : null;
      const credits = data && data.credits ? data.credits : null;
      const activity = data && data.activity ? data.activity : null;
      const burn = computeBurn(key, credits, activity);
      const free = computeFreeQuota(key && key.freeModelDaily ? key.freeModelDaily : null);
      const balance = credits && typeof credits.balance === 'number' ? credits.balance
        : key && typeof key.limitRemaining === 'number' ? key.limitRemaining : null;
      const used = credits && typeof credits.totalUsage === 'number' ? credits.totalUsage
        : key && typeof key.usage === 'number' ? key.usage : null;
      const total = credits && typeof credits.totalCredits === 'number' ? credits.totalCredits
        : key && typeof key.limit === 'number' ? key.limit : null;
      const usedPct = total && total > 0 && used !== null ? (used / total) * 100 : null;
      const barColor = usedPct === null ? T.brand : usedPct >= 90 ? T.error : usedPct >= 70 ? T.warn : T.success;
      const daysLeftColor = burn.daysLeft === null ? T.primary : burn.daysLeft < 3 ? T.error : burn.daysLeft < 7 ? T.warn : T.primary;
      const subtitle = key
        ? [key.label || 'API Key', key.isFreeTier ? '免费层' : null, credits ? '含充值余额' : '仅 Key 数据'].filter(Boolean).join(' · ')
        : '查看 OpenRouter 的用量、余额与消耗速度';

      const header = h('div', { style: { display: 'flex', alignItems: 'flex-start', gap: 12, marginBottom: 20 } },
        h('div', { style: { flex: 1, minWidth: 0 } },
          h('div', { style: { fontSize: 19, fontWeight: 650, color: T.primary, letterSpacing: '-0.01em' } }, TITLE),
          h('div', { style: { fontSize: 12, color: T.tertiary, marginTop: 4 } }, subtitle)),
        h('div', { style: { display: 'flex', gap: 8, flexShrink: 0 } },
          data && data.fetchedAt
            ? h('div', { style: { fontSize: 11, color: T.caption, alignSelf: 'center', marginRight: 4 } },
              '更新于 ' + new Date(data.fetchedAt).toLocaleTimeString('zh-CN', { hour12: false }))
            : null,
          h('button', {
            onClick: load, title: '立即刷新',
            style: { background: 'transparent', border: '1px solid ' + T.border, borderRadius: 8, padding: '6px 12px', cursor: 'pointer', color: T.secondary, fontSize: 12 },
          }, '刷新'),
          h('button', {
            onClick: () => setShowSettings(!showSettings),
            style: {
              background: showSettings ? T.layer2 : 'transparent', border: '1px solid ' + T.border, borderRadius: 8,
              padding: '6px 12px', cursor: 'pointer', color: showSettings ? T.primary : T.secondary, fontSize: 12,
            },
          }, '密钥设置')));

      const body = [];

      if (loading && !data) {
        body.push(h('div', { key: 'loading', style: { ...CARD, color: T.tertiary, fontSize: 13 } }, '正在读取 OpenRouter 额度…'));
      } else if (!configured) {
        body.push(h('div', { key: 'empty', style: { ...CARD, lineHeight: 1.8 } },
          h('div', { style: { fontSize: 14, fontWeight: 600, color: T.primary, marginBottom: 6 } }, '还没有配置 OpenRouter Key'),
          h('div', { style: { fontSize: 13, color: T.secondary } },
            '1. 打开 ',
            h('a', { href: 'https://openrouter.ai/keys', target: '_blank', rel: 'noreferrer', style: { color: T.brand } }, 'openrouter.ai/keys'),
            ' 复制一个 Key；'),
          h('div', { style: { fontSize: 13, color: T.secondary } }, '2. 点右上角「密钥设置」粘进去保存；'),
          h('div', { style: { fontSize: 13, color: T.secondary } },
            '3. 想看充值余额和 30 天曲线，再补一个 Management Key（可选）。')));
      } else if (error && !key) {
        const networkLike = /failed|timeout|unreachable|ECONN|socket|TLS|CONNECT|ENOTFOUND/i.test(error);
        body.push(h('div', { key: 'error', style: { ...CARD, borderColor: T.error } },
          h('div', { style: { fontSize: 13, fontWeight: 600, color: T.error, marginBottom: 6 } }, '读取失败'),
          h('div', { style: { fontSize: 12, color: T.secondary, wordBreak: 'break-all', lineHeight: 1.7 } }, error),
          networkLike ? h('div', { style: { fontSize: 12, color: T.tertiary, marginTop: 8, lineHeight: 1.7 } },
            '宿主进程连不上 openrouter.ai：插件会先试直连，再试 HTTPS_PROXY 里的代理。网络恢复后点「刷新」。') : null,
          h('button', {
            onClick: load,
            style: { marginTop: 12, background: T.brand, color: '#fff', border: '1px solid ' + T.brand, borderRadius: 8, padding: '6px 14px', cursor: 'pointer', fontSize: 12 },
          }, '重试')));
      } else if (key) {
        // headline numbers
        body.push(h('div', { key: 'stats', style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 } },
          h(Stat, {
            label: credits ? '账户余额' : 'Key 剩余额度',
            value: fmtUsd(balance),
            sub: total !== null ? (credits ? '充值总额 ' + fmtUsd(total) : 'Key 上限 ' + fmtUsd(total)) : '不限额 Key',
            color: balance !== null && balance < 1 ? T.error : T.primary,
          }),
          h(Stat, {
            label: credits ? '累计已用' : 'Key 累计用量',
            value: fmtUsd(used),
            sub: usedPct !== null ? '占 ' + fmtPct(usedPct) : '无上限',
            hint: usedPct !== null ? '剩余 ' + fmtPct(100 - Math.min(100, usedPct)) : null,
          }),
          h(Stat, {
            label: '预计可用',
            value: fmtDays(burn.daysLeft),
            sub: burn.exhaustDate ? '约 ' + burn.exhaustDate + ' 用完' : (burn.source || '暂无消耗'),
            hint: burn.effectiveBurn !== null ? '按 ' + burn.source + ' ' + fmtUsd(burn.effectiveBurn) + '/天' : null,
            color: daysLeftColor,
          })));

        // progress
        if (usedPct !== null) {
          body.push(h('div', { key: 'progress', style: { ...CARD, marginTop: 12 } },
            h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 10 } },
              h('div', { style: LABEL }, credits ? '充值额度使用进度' : 'Key 上限使用进度'),
              h('div', { style: { fontSize: 12, color: T.secondary } }, fmtUsd(used) + ' / ' + fmtUsd(total))),
            h(Bar, { value: usedPct, max: 100, color: barColor, height: 10 }),
            h('div', { style: { display: 'flex', justifyContent: 'space-between', fontSize: 11, color: T.caption, marginTop: 8 } },
              h('span', null, '已用 ' + fmtPct(usedPct)),
              h('span', null, '剩余 ' + fmtPct(100 - Math.min(100, usedPct))))));
        }

        // periods
        body.push(h('div', { key: 'periods', style: { ...CARD, marginTop: 12 } },
          h('div', { style: { ...LABEL, marginBottom: 4 } }, '分周期用量'),
          h(Row, { label: '今日（UTC 零点重置）', value: fmtUsd(key.usageDaily) }),
          h(Row, { label: '本周', value: fmtUsd(key.usageWeekly) }),
          h(Row, { label: '本月', value: fmtUsd(key.usageMonthly) }),
          h(Row, { label: '日均消耗', value: burn.effectiveBurn !== null ? fmtUsd(burn.effectiveBurn) + ' / 天' : '—' }),
          h(Row, { label: '按今日速度可用', value: burn.todayDaysLeft !== null ? fmtDays(burn.todayDaysLeft) : '—', muted: burn.todayDaysLeft === null, last: true })));

        // free-model day cap: 1000 requests/day on this account
        if (free) {
          const freeColor = free.pctUsed === null ? T.success
            : free.pctUsed >= 90 ? T.error : free.pctUsed >= 70 ? T.warn : T.success;
          body.push(h('div', { key: 'free', style: { ...CARD, marginTop: 12 } },
            h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 10 } },
              h('div', { style: LABEL }, '免费模型配额'),
              h('div', { style: { fontSize: 12, color: T.secondary } },
                fmtInt(free.used) + ' / ' + fmtInt(free.limit) + ' 次')),
            h(Bar, { value: free.pctUsed, max: 100, color: freeColor, height: 10 }),
            h('div', { style: { display: 'flex', justifyContent: 'space-between', fontSize: 11, color: T.caption, marginTop: 8 } },
              h('span', null, '还剩 ' + fmtInt(free.remaining) + ' 次'),
              h('span', null, 'UTC 零点重置')),
            h('div', { style: { marginTop: 10 } },
              h(Row, { label: '今天已用', value: fmtInt(free.used) + ' 次' }),
              h(Row, {
                label: '今日均速',
                value: free.perHour !== null ? (Math.round(free.perHour * 10) / 10) + ' 次 / 小时' : '—',
                muted: free.perHour === null,
              }),
              h(Row, {
                label: '按此速度可用',
                value: free.hoursToCap === null ? '不会用完'
                  : free.willExhaust ? fmtHours(free.hoursToCap) + '（约 ' + free.clock + ' UTC 耗尽）'
                    : '撑到今天结束',
                muted: free.hoursToCap === null,
                last: true,
              })),
            h('div', { style: { fontSize: 11, color: free.willExhaust ? T.warn : T.caption, marginTop: 8, lineHeight: 1.7 } },
              free.willExhaust
                ? '照今天的请求节奏，配额会在 UTC ' + free.clock + ' 前后用尽，之后到零点之间只能用付费模型。'
                : '照今天的请求节奏，到 UTC 零点预计累计约 ' + fmtInt(free.predictedToday) + ' 次，不会触顶。')));
        }

        if (burn.diverges && burn.todayUsage !== null) {
          body.push(h('div', {
            key: 'warn',
            style: { marginTop: 12, padding: '12px 14px', borderRadius: 12, border: '1px solid ' + T.border, background: T.layer2, fontSize: 12.5, color: T.warn, lineHeight: 1.7 },
          }, '今日已花 ' + fmtUsd(burn.todayUsage) + '，是日均 ' + fmtUsd(burn.effectiveBurn) + ' 的 ' + (burn.todayUsage / burn.effectiveBurn).toFixed(1) + ' 倍；按今天的速度约 ' + fmtDays(burn.todayDaysLeft) + ' 用完。'));
        }

        // chart
        if (activity && Array.isArray(activity.daily) && activity.daily.length) {
          body.push(h('div', { key: 'chart', style: { ...CARD, marginTop: 12 } },
            h('div', { style: { ...LABEL, marginBottom: 12 } }, '近 14 天每日消耗'),
            h(Chart, { activity, height: 96 })));
        }

        // models
        const models = activity && Array.isArray(activity.models) ? activity.models : [];
        if (models.length) {
          body.push(h('div', { key: 'models', style: { ...CARD, marginTop: 12 } },
            h('div', { style: { ...LABEL, marginBottom: 4 } }, '近 30 天最耗额模型'),
            models.map((m, i) => h(Row, {
              key: m.model,
              label: m.model,
              value: fmtUsd(m.usage) + (m.requests ? ' · ' + Math.round(m.requests) + ' 次' : ''),
              last: i === models.length - 1,
            }))));
        }

        if (data && !credits) {
          body.push(h('div', {
            key: 'mgmt-hint',
            style: { marginTop: 12, padding: '12px 14px', borderRadius: 12, border: '1px dashed ' + T.border, fontSize: 12, color: T.tertiary, lineHeight: 1.7 },
          }, '这个推理 Key 读不到账户级数据：显示的是它自己的用量' + (key && typeof key.limit === 'number' ? '与上限。' : '（该 Key 未设上限，真正的天花板是账户余额）。')
            + '充值余额、30 天曲线和模型分布需要 Management Key —— 在「密钥设置」第二个框里补一个即可。'));
        }

        body.push(h('div', { key: 'foot', style: { marginTop: 16, fontSize: 11, color: T.caption, lineHeight: 1.8 } },
          '数据来自 openrouter.ai/api/v1（/key' + (credits || activity ? '、/credits、/activity' : '') + '），由宿主进程代理请求；每 60 秒自动刷新一次。'));
      }

      if (showSettings) {
        body.push(h('div', { key: 'settings', style: { ...CARD, marginTop: 12 } },
          h('div', { style: { fontSize: 13, fontWeight: 600, color: T.primary, marginBottom: 14 } }, 'OpenRouter 密钥设置'),
          h(SettingsForm, { status, onSaved: (nextStatus) => { setStatus(nextStatus); load(); } })));
      }

      return h('div', { style: { height: '100%', overflowY: 'auto', background: 'transparent' } },
        h('div', { style: { maxWidth: 900, margin: '0 auto', padding: '28px 28px 56px' } },
          header,
          body));
    }

    function QuotaIcon({ size }) {
      const s = size || 18;
      return h('svg', {
        width: s, height: s, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true',
      },
        h('circle', { cx: 12, cy: 12, r: 9 }),
        h('path', { d: 'M12 7.5v9' }),
        h('path', { d: 'M15 9.6c0-1-1.3-1.7-3-1.7s-3 .7-3 1.7 1.3 1.5 3 1.9 3 .8 3 1.9-1.3 1.6-3 1.6-3-.6-3-1.6' }));
    }

    return {
      inject: ['slots', 'layout'],
      apply(ctx) {
        // One entry in the sidebar's panel list, between 插件市场 and 自动化任务.
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 8.6,
          label: () => TITLE,
        }, QuotaIcon));
        // The page it opens in the main column.
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
        }, QuotaPage));

        // Do not leave the frame pointing at a page that no longer exists.
        return () => {
          const layout = ctx.layout;
          if (!layout || typeof layout.selectPanel !== 'function') return;
          const snapshot = layout.panelInfo && layout.panelInfo.getSnapshot
            ? layout.panelInfo.getSnapshot()
            : null;
          if (snapshot && snapshot.activePanelId === PANEL_ID) layout.selectPanel(null);
        };
      },
    };
  },
});

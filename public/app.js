(function () {
  'use strict';

  const LOCAL_STORAGE_KEY = 'supermart_ops_state_v1';

  let state = null;
  let activeView = 'dashboard';

  // Per-view UI filters
  const uiFilters = {
    issueStatus: 'all',
    issueCategory: 'all',
    issueSearch: '',
    taskFilter: 'all',
    taskStaff: 'all',
    reportTier: 'all',
    reportDept: 'all',
    invFilter: 'all',
    invSearch: ''
  };

  let activeModalSubmitHandler = null;
  let toastTimer = null;

  // SVG Icons for navigation
  const NAV_ICONS = {
    dashboard: '<svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/></svg>',
    issues: '<svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>',
    tasks: '<svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>',
    reports: '<svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>',
    inventory: '<svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>',
    checklists: '<svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="10" y1="6" x2="21" y2="6"/><line x1="10" y1="12" x2="21" y2="12"/><line x1="10" y1="18" x2="21" y2="18"/><polyline points="3 6 4 7 6 5"/><polyline points="3 12 4 13 6 11"/><polyline points="3 18 4 19 6 17"/></svg>',
    vendors: '<svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="1" y="3" width="15" height="13"/><polygon points="16 8 20 8 23 11 23 16 16 16 16 8"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/></svg>'
  };

  function getLang() {
    return (state && state.language && window.I18N[state.language]) ? state.language : 'gu';
  }

  function t(path) {
    const langObj = window.I18N[getLang()] || window.I18N.en;
    const parts = path.split('.');
    let cur = langObj;
    for (const p of parts) {
      if (cur && Object.prototype.hasOwnProperty.call(cur, p)) {
        cur = cur[p];
      } else {
        // Fallback to English
        let fb = window.I18N.en;
        for (const fp of parts) {
          fb = fb ? fb[fp] : null;
        }
        return fb || path;
      }
    }
    return cur;
  }

  function escapeHtml(val) {
    return String(val == null ? '' : val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function showToast(msg) {
    const el = document.getElementById('app-toast');
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.hidden = true;
    }, 2800);
  }

  let backendPostAllowed = true;

  async function loadInitialState() {
    try {
      const resp = await fetch('/api/state');
      if (resp.ok) {
        const payload = await resp.json();
        if (payload && payload.state && Array.isArray(payload.state.staff)) {
          state = payload.state;
          try { localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state)); } catch (_e) {}
          return;
        }
      }
    } catch (_e) {
      // Fallback to localStorage
    }

    try {
      const cached = localStorage.getItem(LOCAL_STORAGE_KEY);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed && Array.isArray(parsed.staff)) {
          state = parsed;
          return;
        }
      }
    } catch (_e) {
      // Ignore parse issue
    }

    state = window.buildInitialSeedState();
    await persistState();
  }

  async function persistState() {
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state));
    } catch (_e) {
      // Ignore quota errors
    }
    if (!backendPostAllowed) return;
    try {
      const resp = await fetch('/api/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ state })
      });
      if (resp.status === 403) {
        backendPostAllowed = false;
      }
    } catch (_e) {
      backendPostAllowed = false;
    }
  }

  // Expiry days calculation
  function daysUntilExpiry(dateStr) {
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    const target = new Date(dateStr + 'T00:00:00');
    const diffMs = target.getTime() - now.getTime();
    return Math.round(diffMs / (1000 * 60 * 60 * 24));
  }

  // Staff Performance Engine combining historical + live tasks
  function computeStaffMetrics() {
    return state.staff.map((member) => {
      const liveTasks = state.tasks.filter((tk) => tk.staffId === member.id);
      const liveEvaluated = liveTasks.filter((tk) =>
        tk.status === 'done_on_time' || tk.status === 'done_late' || tk.status === 'missed'
      );
      const liveOnTime = liveTasks.filter((tk) => tk.status === 'done_on_time').length;
      const liveLate = liveTasks.filter((tk) => tk.status === 'done_late').length;
      const liveMissed = liveTasks.filter((tk) => tk.status === 'missed').length;
      const livePending = liveTasks.filter((tk) => tk.status === 'pending' || tk.status === 'in_progress').length;

      let liveQualSum = 0;
      let liveQualCount = 0;
      liveTasks.forEach((tk) => {
        if (typeof tk.qualityRating === 'number' && tk.qualityRating > 0) {
          liveQualSum += tk.qualityRating;
          liveQualCount += 1;
        }
      });

      const totalAssigned = member.histAssigned + liveTasks.length;
      const totalEvaluated = member.histAssigned + liveEvaluated.length;
      const totalOnTime = member.histOnTime + liveOnTime;
      const totalLate = member.histLate + liveLate;
      const totalMissed = member.histMissed + liveMissed;

      const ratedCount = member.histRatedCount + liveQualCount;
      const avgQuality = ratedCount > 0
        ? (member.histQualitySum + liveQualSum) / ratedCount
        : 3.5;

      const onTimeRate = totalEvaluated > 0 ? (totalOnTime / totalEvaluated) : 0.75;
      const completionRate = totalEvaluated > 0 ? ((totalOnTime + totalLate) / totalEvaluated) : 0.85;

      const attendanceAdjDays = member.attendanceToday === 'absent' ? 0 : 1;
      const attendanceRate = (member.monthDaysPresent + attendanceAdjDays) / (member.monthDaysTotal + 1);
      const lateArrivals = member.lateDaysMonth + (member.attendanceToday === 'late' ? 1 : 0);

      // Weighted score out of 100
      // 42% On-time execution, 15% overall completion, 28% quality rating, 15% attendance & punctuality
      let rawScore =
        (onTimeRate * 42) +
        (completionRate * 15) +
        ((avgQuality / 5) * 28) +
        (attendanceRate * 15) -
        Math.min(8, totalMissed * 2.2) -
        Math.min(5, lateArrivals * 0.7);

      const score = Math.max(18, Math.min(99, Math.round(rawScore)));

      let tier = 'steady';
      if (score >= 82 && totalMissed <= 1) {
        tier = 'top';
      } else if (score < 65 || totalMissed >= 3) {
        tier = 'underperforming';
      }

      return {
        ...member,
        totalAssigned,
        totalOnTime,
        totalLate,
        totalMissed,
        livePending,
        avgQuality: Number(avgQuality.toFixed(1)),
        onTimePct: Math.round(onTimeRate * 100),
        attendancePct: Math.round(attendanceRate * 100),
        lateArrivals,
        score,
        tier
      };
    }).sort((a, b) => b.score - a.score);
  }

  function priorityBadge(priority) {
    const map = {
      critical: 'badge-danger',
      high: 'badge-warn',
      medium: 'badge-info',
      low: 'badge-neutral'
    };
    return `<span class="badge ${map[priority] || 'badge-neutral'}">${escapeHtml(t('priorities.' + priority))}</span>`;
  }

  function issueStatusBadge(st) {
    const map = {
      open: 'badge-warn',
      in_progress: 'badge-info',
      escalated: 'badge-danger',
      resolved: 'badge-ok'
    };
    return `<span class="badge ${map[st] || 'badge-neutral'}">${escapeHtml(t('issueStatuses.' + st))}</span>`;
  }

  function taskStatusBadge(st) {
    const map = {
      pending: 'badge-neutral',
      in_progress: 'badge-info',
      done_on_time: 'badge-ok',
      done_late: 'badge-warn',
      missed: 'badge-danger'
    };
    return `<span class="badge ${map[st] || 'badge-neutral'}">${escapeHtml(t('taskStatuses.' + st))}</span>`;
  }

  function perfTierBadge(tier) {
    const map = {
      top: 'badge-ok',
      steady: 'badge-info',
      underperforming: 'badge-danger'
    };
    return `<span class="badge ${map[tier] || 'badge-neutral'}">${escapeHtml(t('perfTiers.' + tier))}</span>`;
  }

  // Modal management
  function openModal(title, bodyHtml, onSubmit) {
    const backdrop = document.getElementById('modal-backdrop');
    document.getElementById('modal-title').textContent = title;
    document.getElementById('modal-body').innerHTML = bodyHtml;
    document.getElementById('modal-cancel-btn').textContent = t('common.cancel');
    document.getElementById('modal-submit-btn').textContent = t('common.save');
    activeModalSubmitHandler = onSubmit;
    backdrop.hidden = false;
  }

  function closeModal() {
    document.getElementById('modal-backdrop').hidden = true;
    activeModalSubmitHandler = null;
  }

  // Navigation & Header Render
  function renderChrome() {
    document.documentElement.lang = getLang();
    document.getElementById('sidebar-app-name').textContent = t('appName');
    document.getElementById('sidebar-app-role').textContent = t('appRole');
    document.getElementById('sidebar-store-name').textContent = t('storeName');
    document.getElementById('btn-reset-demo').textContent = t('resetDemo');

    document.querySelectorAll('.lang-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.lang === getLang());
    });

    const openIssuesCount = state.issues.filter((i) => i.status !== 'resolved').length;
    const urgentIssuesCount = state.issues.filter((i) => i.status !== 'resolved' && (i.priority === 'critical' || i.priority === 'high')).length;
    const pendingTasksCount = state.tasks.filter((tk) => tk.status === 'pending' || tk.status === 'in_progress').length;
    const staffMetrics = computeStaffMetrics();
    const underPerfCount = staffMetrics.filter((s) => s.tier === 'underperforming').length;
    const alertInvCount = state.inventory.filter((it) => it.stock <= it.minStock || daysUntilExpiry(it.expiryDate) <= 7).length;
    const pendingCheckCount = state.checklists.filter((c) => !c.done).length;
    const pendingVendorCount = state.vendors.filter((v) => v.status === 'expected').length;

    const navItems = [
      { id: 'dashboard', badge: null, urgent: false },
      { id: 'issues', badge: openIssuesCount, urgent: urgentIssuesCount > 0 },
      { id: 'tasks', badge: pendingTasksCount, urgent: false },
      { id: 'reports', badge: underPerfCount > 0 ? `${underPerfCount}!` : null, urgent: underPerfCount > 0 },
      { id: 'inventory', badge: alertInvCount, urgent: alertInvCount > 0 },
      { id: 'checklists', badge: pendingCheckCount, urgent: false },
      { id: 'vendors', badge: pendingVendorCount, urgent: false }
    ];

    const navEl = document.getElementById('main-nav');
    navEl.innerHTML = navItems.map((item) => `
      <button type="button" class="nav-btn ${activeView === item.id ? 'active' : ''}" id="nav-${item.id}" data-view="${item.id}">
        <span class="nav-btn-left">
          ${NAV_ICONS[item.id]}
          <span>${escapeHtml(t('nav.' + item.id))}</span>
        </span>
        ${item.badge ? `<span class="nav-badge ${item.urgent ? 'urgent' : ''}">${escapeHtml(item.badge)}</span>` : ''}
      </button>
    `).join('');

    navEl.querySelectorAll('.nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeView = btn.dataset.view;
        renderAll();
      });
    });

    document.getElementById('page-heading').textContent = t('nav.' + activeView);
    document.getElementById('page-subheading').textContent = t('subtitles.' + activeView);

    // Topbar Primary Action
    const actionWrap = document.getElementById('topbar-primary-action');
    if (activeView === 'issues' || activeView === 'dashboard') {
      actionWrap.innerHTML = `<button type="button" class="btn btn-primary" id="top-report-issue-btn">${escapeHtml(t('issues.newBtn'))}</button>`;
      document.getElementById('top-report-issue-btn').addEventListener('click', openNewIssueModal);
    } else if (activeView === 'tasks') {
      actionWrap.innerHTML = `<button type="button" class="btn btn-primary" id="top-new-task-btn">${escapeHtml(t('tasks.newBtn'))}</button>`;
      document.getElementById('top-new-task-btn').addEventListener('click', openNewTaskModal);
    } else if (activeView === 'reports') {
      actionWrap.innerHTML = `
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn-secondary" id="top-print-report-btn">${escapeHtml(t('common.printReport'))}</button>
          <button type="button" class="btn btn-primary" id="top-export-csv-btn">${escapeHtml(t('common.exportCsv'))}</button>
        </div>
      `;
      document.getElementById('top-print-report-btn').addEventListener('click', () => window.print());
      document.getElementById('top-export-csv-btn').addEventListener('click', exportStaffReportCsv);
    } else if (activeView === 'inventory') {
      actionWrap.innerHTML = `<button type="button" class="btn btn-primary" id="top-new-sku-btn">${escapeHtml(t('inventory.newBtn'))}</button>`;
      document.getElementById('top-new-sku-btn').addEventListener('click', openNewProductModal);
    } else if (activeView === 'checklists') {
      actionWrap.innerHTML = `<button type="button" class="btn btn-primary" id="top-new-chk-btn">${escapeHtml(t('checklists.addBtn'))}</button>`;
      document.getElementById('top-new-chk-btn').addEventListener('click', openNewChecklistModal);
    } else if (activeView === 'vendors') {
      actionWrap.innerHTML = `<button type="button" class="btn btn-primary" id="top-new-po-btn">${escapeHtml(t('vendors.newBtn'))}</button>`;
      document.getElementById('top-new-po-btn').addEventListener('click', openNewVendorPoModal);
    } else {
      actionWrap.innerHTML = '';
    }
  }

  // ==================== VIEW 1: DASHBOARD ====================
  function renderDashboard(container) {
    const presentCount = state.staff.filter((s) => s.attendanceToday !== 'absent').length;
    const lateStaffCount = state.staff.filter((s) => s.attendanceToday === 'late').length;

    const doneTasks = state.tasks.filter((tk) => tk.status === 'done_on_time' || tk.status === 'done_late').length;
    const problemTasks = state.tasks.filter((tk) => tk.status === 'done_late' || tk.status === 'missed').length;

    const openIssues = state.issues.filter((i) => i.status !== 'resolved');
    const critHighIssues = openIssues.filter((i) => i.priority === 'critical' || i.priority === 'high');

    const lowStockItems = state.inventory.filter((it) => it.stock <= it.minStock);
    const nearExpiryItems = state.inventory.filter((it) => daysUntilExpiry(it.expiryDate) <= 7);

    const staffMetrics = computeStaffMetrics();
    const topTwo = staffMetrics.filter((s) => s.tier === 'top').slice(0, 2);
    const bottomThree = staffMetrics.filter((s) => s.tier === 'underperforming').slice().reverse();

    const checklistGroups = ['opening', 'midday', 'closing'].map((grp) => {
      const items = state.checklists.filter((c) => c.group === grp);
      const done = items.filter((c) => c.done).length;
      const pct = items.length ? Math.round((done / items.length) * 100) : 0;
      return { grp, done, total: items.length, pct };
    });

    const urgentQueue = state.inventory
      .filter((it) => it.stock <= it.minStock || daysUntilExpiry(it.expiryDate) <= 5)
      .slice(0, 5);

    container.innerHTML = `
      <section class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-label"><span>${escapeHtml(t('kpi.staffOnFloor'))}</span></div>
          <div class="kpi-value">${presentCount} / ${state.staff.length}</div>
          <div class="kpi-meta">
            <span class="badge ${lateStaffCount > 0 ? 'badge-warn' : 'badge-ok'}">${lateStaffCount} ${escapeHtml(t('kpi.lateCount'))}</span>
          </div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label"><span>${escapeHtml(t('kpi.tasksToday'))}</span></div>
          <div class="kpi-value">${doneTasks} / ${state.tasks.length}</div>
          <div class="kpi-meta">
            <span class="badge ${problemTasks > 0 ? 'badge-danger' : 'badge-ok'}">${problemTasks} ${escapeHtml(t('kpi.overdueTasks'))}</span>
          </div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label"><span>${escapeHtml(t('kpi.openIssues'))}</span></div>
          <div class="kpi-value">${openIssues.length}</div>
          <div class="kpi-meta">
            <span class="badge ${critHighIssues.length > 0 ? 'badge-danger' : 'badge-ok'}">${critHighIssues.length} ${escapeHtml(t('kpi.criticalIssues'))}</span>
          </div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label"><span>${escapeHtml(t('kpi.stockAlerts'))}</span></div>
          <div class="kpi-value">${lowStockItems.length + nearExpiryItems.length}</div>
          <div class="kpi-meta">
            <span class="badge badge-warn">${lowStockItems.length} ${escapeHtml(t('kpi.lowStock'))}</span>
            <span class="badge badge-danger">${nearExpiryItems.length} ${escapeHtml(t('kpi.nearExpiry'))}</span>
          </div>
        </div>
      </section>

      <div class="grid-2">
        <!-- Urgent Maintenance & Issues -->
        <section class="panel">
          <div class="panel-header">
            <div>
              <h2 class="panel-title">${escapeHtml(t('dashboard.urgentIssuesTitle'))}</h2>
              <p class="panel-subtitle">${escapeHtml(t('dashboard.urgentIssuesSub'))}</p>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" data-goto="issues">${escapeHtml(t('common.viewAll'))}</button>
          </div>
          <div class="panel-body">
            <div class="action-list">
              ${openIssues.slice(0, 4).map((iss) => `
                <div class="action-row">
                  <div>
                    <div class="action-row-title">
                      <span class="mono" style="color:var(--ink-muted);margin-right:6px;">${escapeHtml(iss.id)}</span>
                      ${escapeHtml(iss.title)}
                    </div>
                    <div class="action-row-meta">
                      ${priorityBadge(iss.priority)}
                      ${issueStatusBadge(iss.status)}
                      <span>${escapeHtml(t('issueCategories.' + iss.category))}</span>
                      <span>• ${escapeHtml(iss.zone)}</span>
                    </div>
                  </div>
                  <button type="button" class="btn btn-ok-soft btn-sm" data-quick-resolve="${escapeHtml(iss.id)}">${escapeHtml(t('issues.resolveBtn'))}</button>
                </div>
              `).join('') || `<div class="empty-state">${escapeHtml(t('common.noRecords'))}</div>`}
            </div>
          </div>
        </section>

        <!-- Staff Performance Watch -->
        <section class="panel">
          <div class="panel-header">
            <div>
              <h2 class="panel-title">${escapeHtml(t('dashboard.perfWatchTitle'))}</h2>
              <p class="panel-subtitle">${escapeHtml(t('dashboard.perfWatchSub'))}</p>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" data-goto="reports">${escapeHtml(t('dashboard.openFullReport'))}</button>
          </div>
          <div class="panel-body">
            ${bottomThree.map((stf) => `
              <div class="perf-row-card">
                <div>
                  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
                    <strong>${escapeHtml(stf.name)}</strong>
                    ${perfTierBadge(stf.tier)}
                  </div>
                  <div style="font-size:12.5px;color:var(--ink-secondary);">
                    ${escapeHtml(t('departments.' + stf.department))} •
                    ${escapeHtml(t('reports.colMissed'))}: <strong>${stf.totalMissed}</strong> •
                    ${escapeHtml(t('reports.colLate'))}: <strong>${stf.totalLate}</strong> •
                    ★ ${stf.avgQuality}/5
                  </div>
                  <div style="font-size:12px;color:var(--danger);margin-top:4px;">${escapeHtml(stf.managerNote)}</div>
                </div>
                <div class="perf-score-circle danger">${stf.score}%</div>
              </div>
            `).join('')}

            ${topTwo.map((stf) => `
              <div class="perf-row-card">
                <div>
                  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
                    <strong>${escapeHtml(stf.name)}</strong>
                    ${perfTierBadge(stf.tier)}
                  </div>
                  <div style="font-size:12.5px;color:var(--ink-secondary);">
                    ${escapeHtml(t('departments.' + stf.department))} •
                    ${escapeHtml(t('reports.colOnTime'))}: <strong>${stf.onTimePct}%</strong> •
                    ★ ${stf.avgQuality}/5
                  </div>
                </div>
                <div class="perf-score-circle ok">${stf.score}%</div>
              </div>
            `).join('')}
          </div>
        </section>
      </div>

      <div class="grid-2">
        <!-- Expiry & Low Stock Queue -->
        <section class="panel">
          <div class="panel-header">
            <div>
              <h2 class="panel-title">${escapeHtml(t('dashboard.expiryStockTitle'))}</h2>
              <p class="panel-subtitle">${escapeHtml(t('dashboard.expiryStockSub'))}</p>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" data-goto="inventory">${escapeHtml(t('common.viewAll'))}</button>
          </div>
          <div class="panel-body">
            <div class="action-list">
              ${urgentQueue.map((it) => {
                const days = daysUntilExpiry(it.expiryDate);
                const isLow = it.stock <= it.minStock;
                return `
                  <div class="action-row">
                    <div>
                      <div class="action-row-title">${escapeHtml(it.name)}</div>
                      <div class="action-row-meta">
                        <span class="mono">${it.stock} / ${it.minStock} ${escapeHtml(it.unit)}</span>
                        ${isLow ? `<span class="badge badge-warn">${escapeHtml(t('kpi.lowStock'))}</span>` : ''}
                        ${days <= 7 ? `<span class="badge ${days <= 1 ? 'badge-danger' : 'badge-warn'}">${days < 0 ? escapeHtml(t('inventory.expired')) : `${days} ${escapeHtml(t('inventory.daysLeft'))}`}</span>` : ''}
                        ${it.clearance ? `<span class="badge badge-ok">${escapeHtml(t('inventory.clearanceApplied'))}</span>` : ''}
                      </div>
                    </div>
                    <div style="display:flex;gap:6px;">
                      ${days <= 5 && days >= 0 && !it.clearance
                        ? `<button type="button" class="btn btn-warn-soft btn-sm" data-dash-clearance="${escapeHtml(it.id)}">${escapeHtml(t('inventory.btnClearance'))}</button>`
                        : `<button type="button" class="btn btn-secondary btn-sm" data-dash-restock="${escapeHtml(it.id)}">${escapeHtml(t('inventory.btnRestock'))}</button>`
                      }
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>
        </section>

        <!-- Daily Checklists Progress -->
        <section class="panel">
          <div class="panel-header">
            <div>
              <h2 class="panel-title">${escapeHtml(t('dashboard.checklistTitle'))}</h2>
              <p class="panel-subtitle">${escapeHtml(t('dashboard.checklistSub'))}</p>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" data-goto="checklists">${escapeHtml(t('common.viewAll'))}</button>
          </div>
          <div class="panel-body">
            ${checklistGroups.map((cg) => `
              <div style="margin-bottom:16px;">
                <div style="display:flex;justify-content:space-between;font-size:13.5px;font-weight:600;margin-bottom:6px;">
                  <span>${escapeHtml(t('checklists.' + cg.grp))}</span>
                  <span class="mono">${cg.done}/${cg.total} (${cg.pct}%)</span>
                </div>
                <div class="progress-track">
                  <div class="progress-fill ${cg.pct === 100 ? 'ok' : 'warn'}" style="width:${cg.pct}%"></div>
                </div>
              </div>
            `).join('')}
          </div>
        </section>
      </div>
    `;

    container.querySelectorAll('[data-goto]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeView = btn.dataset.goto;
        renderAll();
      });
    });

    container.querySelectorAll('[data-quick-resolve]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const issue = state.issues.find((x) => x.id === btn.dataset.quickResolve);
        if (issue) {
          issue.status = 'resolved';
          await persistState();
          renderAll();
          showToast(`${issue.id} -> ${t('issueStatuses.resolved')}`);
        }
      });
    });

    container.querySelectorAll('[data-dash-clearance]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const item = state.inventory.find((x) => x.id === btn.dataset.dashClearance);
        if (item) {
          item.clearance = true;
          await persistState();
          renderAll();
          showToast(t('inventory.clearanceApplied'));
        }
      });
    });

    container.querySelectorAll('[data-dash-restock]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const item = state.inventory.find((x) => x.id === btn.dataset.dashRestock);
        if (item) {
          item.stock += 10;
          await persistState();
          renderAll();
          showToast(`${item.name}: +10`);
        }
      });
    });
  }

  // ==================== VIEW 2: MAINTENANCE & STORE ISSUES ====================
  function renderIssues(container) {
    const statuses = ['all', 'open', 'in_progress', 'escalated', 'resolved'];
    const categories = ['all', 'refrigeration', 'pos_billing', 'electrical_plumbing', 'cleanliness_safety', 'shelf_equipment', 'customer_dispute', 'other'];

    const filtered = state.issues.filter((iss) => {
      if (uiFilters.issueStatus !== 'all' && iss.status !== uiFilters.issueStatus) return false;
      if (uiFilters.issueCategory !== 'all' && iss.category !== uiFilters.issueCategory) return false;
      if (uiFilters.issueSearch.trim()) {
        const q = uiFilters.issueSearch.toLowerCase();
        const hay = `${iss.id} ${iss.title} ${iss.description} ${iss.zone} ${iss.assignedTo}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    container.innerHTML = `
      <div class="toolbar">
        <div class="filter-group">
          ${statuses.map((st) => `
            <button type="button" class="chip ${uiFilters.issueStatus === st ? 'active' : ''}" data-iss-status="${st}">
              ${escapeHtml(st === 'all' ? t('common.all') : t('issueStatuses.' + st))}
            </button>
          `).join('')}
        </div>
        <div class="filter-group">
          <select class="select-control" id="issue-cat-select" aria-label="Filter by issue category">
            ${categories.map((cat) => `
              <option value="${cat}" ${uiFilters.issueCategory === cat ? 'selected' : ''}>
                ${escapeHtml(cat === 'all' ? `${t('common.category')}: ${t('common.all')}` : t('issueCategories.' + cat))}
              </option>
            `).join('')}
          </select>
          <input type="search" class="input-control search-input" id="issue-search-input" placeholder="${escapeHtml(t('common.search'))}" value="${escapeHtml(uiFilters.issueSearch)}" />
        </div>
      </div>

      <section class="panel">
        <div class="panel-body no-pad">
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>${escapeHtml(t('issues.ticketCol'))}</th>
                  <th>${escapeHtml(t('issues.issueCol'))}</th>
                  <th>${escapeHtml(t('issues.zoneCol'))}</th>
                  <th>${escapeHtml(t('common.status'))}</th>
                  <th>${escapeHtml(t('issues.ownerCol'))}</th>
                  <th>${escapeHtml(t('common.actions'))}</th>
                </tr>
              </thead>
              <tbody>
                ${filtered.map((iss) => `
                  <tr class="${iss.status !== 'resolved' && iss.priority === 'critical' ? 'row-highlight-danger' : ''}">
                    <td class="mono"><strong>${escapeHtml(iss.id)}</strong><div style="font-size:11px;color:var(--ink-muted);">${escapeHtml(iss.reportedAt)}</div></td>
                    <td style="max-width:300px;">
                      <div style="font-weight:600;margin-bottom:3px;">${escapeHtml(iss.title)}</div>
                      <div style="font-size:12px;color:var(--ink-secondary);">${escapeHtml(iss.description)}</div>
                      ${iss.notes ? `<div style="font-size:11.5px;color:var(--brand);margin-top:4px;">Note: ${escapeHtml(iss.notes)}</div>` : ''}
                    </td>
                    <td>
                      <div style="font-weight:600;margin-bottom:4px;">${escapeHtml(iss.zone)}</div>
                      <span class="badge badge-neutral">${escapeHtml(t('issueCategories.' + iss.category))}</span>
                      <div style="font-size:11px;color:var(--ink-muted);margin-top:3px;">SLA: ${escapeHtml(iss.slaTarget)}</div>
                    </td>
                    <td>
                      <div style="display:flex;flex-direction:column;align-items:flex-start;gap:5px;">
                        ${priorityBadge(iss.priority)}
                        ${issueStatusBadge(iss.status)}
                      </div>
                    </td>
                    <td style="max-width:150px;">${escapeHtml(iss.assignedTo)}</td>
                    <td>
                      <div style="display:flex;gap:5px;flex-wrap:wrap;">
                        ${iss.status === 'open' ? `<button type="button" class="btn btn-secondary btn-sm" data-iss-action="in_progress" data-id="${escapeHtml(iss.id)}">${escapeHtml(t('issues.startBtn'))}</button>` : ''}
                        ${iss.status !== 'resolved' ? `<button type="button" class="btn btn-ok-soft btn-sm" data-iss-action="resolved" data-id="${escapeHtml(iss.id)}">${escapeHtml(t('issues.resolveBtn'))}</button>` : ''}
                        ${iss.status !== 'resolved' && iss.status !== 'escalated' ? `<button type="button" class="btn btn-danger-soft btn-sm" data-iss-action="escalated" data-id="${escapeHtml(iss.id)}">${escapeHtml(t('issues.escalateBtn'))}</button>` : ''}
                        ${iss.status === 'resolved' ? `<button type="button" class="btn btn-secondary btn-sm" data-iss-action="open" data-id="${escapeHtml(iss.id)}">${escapeHtml(t('issues.reopenBtn'))}</button>` : ''}
                      </div>
                    </td>
                  </tr>
                `).join('') || `<tr><td colspan="6" class="empty-state">${escapeHtml(t('common.noRecords'))}</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    `;

    container.querySelectorAll('[data-iss-status]').forEach((btn) => {
      btn.addEventListener('click', () => {
        uiFilters.issueStatus = btn.dataset.issStatus;
        renderIssues(container);
      });
    });

    document.getElementById('issue-cat-select').addEventListener('change', (e) => {
      uiFilters.issueCategory = e.target.value;
      renderIssues(container);
    });

    document.getElementById('issue-search-input').addEventListener('input', (e) => {
      uiFilters.issueSearch = e.target.value;
      renderIssues(container);
    });

    container.querySelectorAll('[data-iss-action]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const iss = state.issues.find((x) => x.id === btn.dataset.id);
        if (!iss) return;
        iss.status = btn.dataset.issAction;
        await persistState();
        renderAll();
        showToast(`${iss.id} -> ${t('issueStatuses.' + iss.status)}`);
      });
    });
  }

  function openNewIssueModal() {
    const catOptions = ['refrigeration', 'pos_billing', 'electrical_plumbing', 'cleanliness_safety', 'shelf_equipment', 'customer_dispute', 'other']
      .map((c) => `<option value="${c}">${escapeHtml(t('issueCategories.' + c))}</option>`)
      .join('');

    const staffOptions = state.staff
      .map((s) => `<option value="${escapeHtml(s.name)}">${escapeHtml(s.name)} (${escapeHtml(t('departments.' + s.department))})</option>`)
      .join('');

    openModal(
      t('issues.modalTitle'),
      `
        <div class="form-field">
          <label for="f-iss-title">${escapeHtml(t('issues.fieldTitle'))} *</label>
          <input id="f-iss-title" class="input-control" required placeholder="e.g. Deep Freezer #3 temperature alarm / Billing printer error" />
        </div>
        <div class="form-grid-2">
          <div class="form-field">
            <label for="f-iss-cat">${escapeHtml(t('common.category'))}</label>
            <select id="f-iss-cat" class="select-control">${catOptions}</select>
          </div>
          <div class="form-field">
            <label for="f-iss-prio">${escapeHtml(t('common.priority'))}</label>
            <select id="f-iss-prio" class="select-control">
              <option value="critical">${escapeHtml(t('priorities.critical'))}</option>
              <option value="high" selected>${escapeHtml(t('priorities.high'))}</option>
              <option value="medium">${escapeHtml(t('priorities.medium'))}</option>
              <option value="low">${escapeHtml(t('priorities.low'))}</option>
            </select>
          </div>
        </div>
        <div class="form-grid-2">
          <div class="form-field">
            <label for="f-iss-zone">${escapeHtml(t('common.location'))} *</label>
            <input id="f-iss-zone" class="input-control" required placeholder="e.g. Dairy Bay 1 / Billing Counter 2" />
          </div>
          <div class="form-field">
            <label for="f-iss-sla">${escapeHtml(t('issues.fieldSla'))}</label>
            <input id="f-iss-sla" class="input-control" value="2 hrs" />
          </div>
        </div>
        <div class="form-field">
          <label for="f-iss-owner">${escapeHtml(t('common.assignedTo'))}</label>
          <select id="f-iss-owner" class="select-control">
            ${staffOptions}
            <option value="External HVAC / Technician Vendor">External HVAC / Technician Vendor</option>
            <option value="POS IT Support Desk">POS IT Support Desk</option>
          </select>
        </div>
        <div class="form-field">
          <label for="f-iss-desc">${escapeHtml(t('issues.fieldDesc'))}</label>
          <textarea id="f-iss-desc" class="textarea-control" rows="3" placeholder="Details, safety action taken, or spare parts needed..."></textarea>
        </div>
      `,
      async () => {
        const nextNum = 101 + state.issues.length;
        const nowStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        state.issues.unshift({
          id: `ISS-${nextNum}`,
          title: document.getElementById('f-iss-title').value.trim(),
          category: document.getElementById('f-iss-cat').value,
          priority: document.getElementById('f-iss-prio').value,
          zone: document.getElementById('f-iss-zone').value.trim(),
          slaTarget: document.getElementById('f-iss-sla').value.trim() || '2 hrs',
          assignedTo: document.getElementById('f-iss-owner').value,
          description: document.getElementById('f-iss-desc').value.trim(),
          status: 'open',
          reportedAt: nowStr,
          notes: ''
        });
        await persistState();
        closeModal();
        activeView = 'issues';
        renderAll();
        showToast(`ISS-${nextNum} logged`);
      }
    );
  }

  // ==================== VIEW 3: TASKS & STAFF SHIFTS ====================
  function renderTasks(container) {
    const taskFilters = ['all', 'pending', 'in_progress', 'done_on_time', 'done_late', 'missed'];
    const staffMap = Object.fromEntries(state.staff.map((s) => [s.id, s]));

    const filteredTasks = state.tasks.filter((tk) => {
      if (uiFilters.taskFilter !== 'all' && tk.status !== uiFilters.taskFilter) return false;
      if (uiFilters.taskStaff !== 'all' && tk.staffId !== uiFilters.taskStaff) return false;
      return true;
    });

    container.innerHTML = `
      <!-- Staff Shift & Attendance Roster -->
      <section class="panel">
        <div class="panel-header">
          <div>
            <h2 class="panel-title">${escapeHtml(t('tasks.shiftRosterTitle'))}</h2>
          </div>
        </div>
        <div class="panel-body no-pad">
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>${escapeHtml(t('tasks.staffCol'))}</th>
                  <th>${escapeHtml(t('common.category'))}</th>
                  <th>${escapeHtml(t('tasks.fieldShift'))}</th>
                  <th>${escapeHtml(t('common.status'))}</th>
                </tr>
              </thead>
              <tbody>
                ${state.staff.map((s) => `
                  <tr>
                    <td><strong>${escapeHtml(s.name)}</strong><div style="font-size:12px;color:var(--ink-muted);">${escapeHtml(s.role)}</div></td>
                    <td>${escapeHtml(t('departments.' + s.department))}</td>
                    <td>${escapeHtml(s.shift)}</td>
                    <td>
                      <div style="display:flex;gap:6px;flex-wrap:wrap;">
                        ${['present', 'late', 'absent'].map((att) => `
                          <button type="button"
                            class="btn btn-sm ${s.attendanceToday === att ? (att === 'present' ? 'btn-ok-soft' : att === 'late' ? 'btn-warn-soft' : 'btn-danger-soft') : 'btn-secondary'}"
                            data-att-staff="${escapeHtml(s.id)}" data-att-val="${att}">
                            ${escapeHtml(t('attendanceStatuses.' + att))}
                          </button>
                        `).join('')}
                      </div>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <!-- Task Execution & Quality Verification -->
      <div class="toolbar">
        <div class="filter-group">
          ${taskFilters.map((tf) => `
            <button type="button" class="chip ${uiFilters.taskFilter === tf ? 'active' : ''}" data-tsk-filter="${tf}">
              ${escapeHtml(tf === 'all' ? t('common.all') : t('taskStatuses.' + tf))}
            </button>
          `).join('')}
        </div>
        <div class="filter-group">
          <select class="select-control" id="task-staff-select" aria-label="Filter by staff member">
            <option value="all">${escapeHtml(t('tasks.staffCol'))}: ${escapeHtml(t('common.all'))}</option>
            ${state.staff.map((s) => `<option value="${escapeHtml(s.id)}" ${uiFilters.taskStaff === s.id ? 'selected' : ''}>${escapeHtml(s.name)}</option>`).join('')}
          </select>
        </div>
      </div>

      <section class="panel">
        <div class="panel-header">
          <h2 class="panel-title">${escapeHtml(t('tasks.taskListTitle'))}</h2>
        </div>
        <div class="panel-body no-pad">
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>${escapeHtml(t('tasks.taskCol'))}</th>
                  <th>${escapeHtml(t('tasks.staffCol'))}</th>
                  <th>${escapeHtml(t('tasks.dueCol'))}</th>
                  <th>${escapeHtml(t('common.priority'))}</th>
                  <th>${escapeHtml(t('common.status'))}</th>
                  <th>${escapeHtml(t('tasks.qualityCol'))}</th>
                  <th>${escapeHtml(t('common.actions'))}</th>
                </tr>
              </thead>
              <tbody>
                ${filteredTasks.map((tk) => {
                  const person = staffMap[tk.staffId];
                  return `
                    <tr class="${tk.status === 'missed' ? 'row-highlight-danger' : ''}">
                      <td class="mono">${escapeHtml(tk.id)}</td>
                      <td style="max-width:300px;">
                        <div style="font-weight:600;">${escapeHtml(tk.title)}</div>
                        <div style="font-size:12px;color:var(--ink-muted);">${escapeHtml(tk.section)}</div>
                      </td>
                      <td><strong>${escapeHtml(person ? person.name : tk.staffId)}</strong></td>
                      <td>
                        <div>${escapeHtml(tk.dueTime)}</div>
                        <div style="font-size:11.5px;color:var(--ink-muted);">${escapeHtml(tk.shift)}</div>
                      </td>
                      <td>${priorityBadge(tk.priority)}</td>
                      <td>${taskStatusBadge(tk.status)}</td>
                      <td style="max-width:220px;">
                        ${tk.qualityRating ? `<div class="mono" style="font-weight:700;color:var(--brand);">★ ${tk.qualityRating}/5</div>` : '<span style="color:var(--ink-muted);">—</span>'}
                        ${tk.managerRemark ? `<div style="font-size:12px;color:var(--ink-secondary);">${escapeHtml(tk.managerRemark)}</div>` : ''}
                      </td>
                      <td>
                        <div style="display:flex;gap:5px;flex-wrap:wrap;">
                          ${tk.status === 'pending' ? `<button type="button" class="btn btn-secondary btn-sm" data-tsk-start="${escapeHtml(tk.id)}">${escapeHtml(t('tasks.btnStart'))}</button>` : ''}
                          <button type="button" class="btn btn-ok-soft btn-sm" data-tsk-verify="${escapeHtml(tk.id)}" data-outcome="done_on_time">${escapeHtml(t('tasks.btnOnTime'))}</button>
                          <button type="button" class="btn btn-warn-soft btn-sm" data-tsk-verify="${escapeHtml(tk.id)}" data-outcome="done_late">${escapeHtml(t('tasks.btnLate'))}</button>
                          <button type="button" class="btn btn-danger-soft btn-sm" data-tsk-verify="${escapeHtml(tk.id)}" data-outcome="missed">${escapeHtml(t('tasks.btnMissed'))}</button>
                        </div>
                      </td>
                    </tr>
                  `;
                }).join('') || `<tr><td colspan="8" class="empty-state">${escapeHtml(t('common.noRecords'))}</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    `;

    container.querySelectorAll('[data-att-staff]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const stf = state.staff.find((s) => s.id === btn.dataset.attStaff);
        if (!stf) return;
        stf.attendanceToday = btn.dataset.attVal;
        await persistState();
        renderAll();
      });
    });

    container.querySelectorAll('[data-tsk-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        uiFilters.taskFilter = btn.dataset.tskFilter;
        renderTasks(container);
      });
    });

    document.getElementById('task-staff-select').addEventListener('change', (e) => {
      uiFilters.taskStaff = e.target.value;
      renderTasks(container);
    });

    container.querySelectorAll('[data-tsk-start]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const tk = state.tasks.find((x) => x.id === btn.dataset.tskStart);
        if (tk) {
          tk.status = 'in_progress';
          await persistState();
          renderAll();
        }
      });
    });

    container.querySelectorAll('[data-tsk-verify]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openVerifyTaskModal(btn.dataset.tskVerify, btn.dataset.outcome);
      });
    });
  }

  function openVerifyTaskModal(taskId, outcome) {
    const tk = state.tasks.find((x) => x.id === taskId);
    if (!tk) return;
    const defaultStars = outcome === 'done_on_time' ? 5 : outcome === 'done_late' ? 3 : 1;

    openModal(
      `${t('tasks.rateModalTitle')} (${tk.id})`,
      `
        <div style="padding:10px 12px;background:var(--bg-canvas);border-radius:8px;font-size:13px;">
          <strong>${escapeHtml(tk.title)}</strong>
          <div style="margin-top:4px;">${taskStatusBadge(outcome)}</div>
        </div>
        <div class="form-field">
          <label for="f-tsk-rating">${escapeHtml(t('tasks.ratingLabel'))}</label>
          <select id="f-tsk-rating" class="select-control">
            ${[5, 4, 3, 2, 1].map((r) => `<option value="${r}" ${ (tk.qualityRating || defaultStars) === r ? 'selected' : ''}>★ ${r} / 5</option>`).join('')}
          </select>
        </div>
        <div class="form-field">
          <label for="f-tsk-remark">${escapeHtml(t('tasks.managerRemark'))}</label>
          <textarea id="f-tsk-remark" class="textarea-control" rows="3" placeholder="e.g. Shelf neatly aligned / Left cartons in aisle...">${escapeHtml(tk.managerRemark || '')}</textarea>
        </div>
      `,
      async () => {
        tk.status = outcome;
        tk.qualityRating = Number(document.getElementById('f-tsk-rating').value);
        tk.managerRemark = document.getElementById('f-tsk-remark').value.trim();
        await persistState();
        closeModal();
        renderAll();
        showToast(`${tk.id} updated — Performance report recalculated`);
      }
    );
  }

  function openNewTaskModal() {
    const staffOpts = state.staff
      .map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)} — ${escapeHtml(t('departments.' + s.department))}</option>`)
      .join('');

    openModal(
      t('tasks.newTaskModalTitle'),
      `
        <div class="form-field">
          <label for="f-new-tsk-title">${escapeHtml(t('tasks.fieldTaskTitle'))} *</label>
          <input id="f-new-tsk-title" class="input-control" required placeholder="e.g. Refill Aisle 4 beverages & verify promo tags" />
        </div>
        <div class="form-grid-2">
          <div class="form-field">
            <label for="f-new-tsk-staff">${escapeHtml(t('tasks.staffCol'))}</label>
            <select id="f-new-tsk-staff" class="select-control">${staffOpts}</select>
          </div>
          <div class="form-field">
            <label for="f-new-tsk-sec">${escapeHtml(t('common.location'))} *</label>
            <input id="f-new-tsk-sec" class="input-control" required placeholder="e.g. Aisle 4 / Counter 2" />
          </div>
        </div>
        <div class="form-grid-2">
          <div class="form-field">
            <label for="f-new-tsk-shift">${escapeHtml(t('tasks.fieldShift'))}</label>
            <select id="f-new-tsk-shift" class="select-control">
              <option value="${escapeHtml(t('tasks.shiftMorning'))}">${escapeHtml(t('tasks.shiftMorning'))}</option>
              <option value="${escapeHtml(t('tasks.shiftEvening'))}">${escapeHtml(t('tasks.shiftEvening'))}</option>
              <option value="${escapeHtml(t('tasks.shiftFull'))}">${escapeHtml(t('tasks.shiftFull'))}</option>
            </select>
          </div>
          <div class="form-field">
            <label for="f-new-tsk-due">${escapeHtml(t('tasks.fieldDueTime'))}</label>
            <input id="f-new-tsk-due" class="input-control" value="01:00 PM" required />
          </div>
        </div>
        <div class="form-field">
          <label for="f-new-tsk-prio">${escapeHtml(t('common.priority'))}</label>
          <select id="f-new-tsk-prio" class="select-control">
            <option value="critical">${escapeHtml(t('priorities.critical'))}</option>
            <option value="high" selected>${escapeHtml(t('priorities.high'))}</option>
            <option value="medium">${escapeHtml(t('priorities.medium'))}</option>
            <option value="low">${escapeHtml(t('priorities.low'))}</option>
          </select>
        </div>
      `,
      async () => {
        const id = `TSK-${201 + state.tasks.length}`;
        state.tasks.unshift({
          id,
          title: document.getElementById('f-new-tsk-title').value.trim(),
          staffId: document.getElementById('f-new-tsk-staff').value,
          section: document.getElementById('f-new-tsk-sec').value.trim(),
          shift: document.getElementById('f-new-tsk-shift').value,
          dueTime: document.getElementById('f-new-tsk-due').value.trim(),
          priority: document.getElementById('f-new-tsk-prio').value,
          status: 'pending',
          qualityRating: null,
          managerRemark: ''
        });
        await persistState();
        closeModal();
        renderAll();
        showToast(`${id} assigned`);
      }
    );
  }

  // ==================== VIEW 4: STAFF PERFORMANCE & OPERATIONS REPORTS ====================
  function renderReports(container) {
    const metrics = computeStaffMetrics();
    const topPerformers = metrics.filter((m) => m.tier === 'top');
    const underPerformers = metrics.filter((m) => m.tier === 'underperforming').slice().reverse();

    const avgTeamScore = Math.round(metrics.reduce((acc, m) => acc + m.score, 0) / (metrics.length || 1));
    const avgOnTime = Math.round(metrics.reduce((acc, m) => acc + m.onTimePct, 0) / (metrics.length || 1));

    const filteredStaff = metrics.filter((m) => {
      if (uiFilters.reportTier !== 'all' && m.tier !== uiFilters.reportTier) return false;
      if (uiFilters.reportDept !== 'all' && m.department !== uiFilters.reportDept) return false;
      return true;
    });

    // Issue category analytics
    const catKeys = ['refrigeration', 'pos_billing', 'cleanliness_safety', 'customer_dispute', 'shelf_equipment', 'electrical_plumbing', 'other'];
    const issueStats = catKeys.map((ck) => {
      const allInCat = state.issues.filter((i) => i.category === ck);
      const openInCat = allInCat.filter((i) => i.status !== 'resolved').length;
      const resolvedInCat = allInCat.filter((i) => i.status === 'resolved').length;
      return { ck, total: allInCat.length, open: openInCat, resolved: resolvedInCat };
    }).filter((x) => x.total > 0);

    container.innerHTML = `
      <!-- Summary Report KPIs -->
      <section class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-label"><span>${escapeHtml(t('reports.kpiAvgScore'))}</span></div>
          <div class="kpi-value">${avgTeamScore}%</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label"><span>${escapeHtml(t('reports.kpiTopCount'))}</span></div>
          <div class="kpi-value" style="color:var(--ok);">${topPerformers.length}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label"><span>${escapeHtml(t('reports.kpiUnderCount'))}</span></div>
          <div class="kpi-value" style="color:var(--danger);">${underPerformers.length}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label"><span>${escapeHtml(t('reports.kpiOnTimeRate'))}</span></div>
          <div class="kpi-value">${avgOnTime}%</div>
        </div>
      </section>

      <!-- Side-by-side: Performing Well vs Not Performing Properly -->
      <div class="grid-2">
        <section class="panel">
          <div class="panel-header">
            <div>
              <h2 class="panel-title">${escapeHtml(t('reports.topPerformersTitle'))}</h2>
              <p class="panel-subtitle">${escapeHtml(t('reports.topPerformersSub'))}</p>
            </div>
          </div>
          <div class="panel-body">
            ${topPerformers.map((m) => `
              <div class="perf-row-card">
                <div>
                  <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px;">
                    <strong>${escapeHtml(m.name)}</strong>
                    <span class="badge badge-ok">${escapeHtml(t('departments.' + m.department))}</span>
                  </div>
                  <div style="font-size:12.5px;color:var(--ink-secondary);">
                    ${escapeHtml(t('reports.colOnTime'))}: <strong>${m.totalOnTime}/${m.totalAssigned} (${m.onTimePct}%)</strong> •
                    ${escapeHtml(t('reports.colQuality'))}: <strong>★ ${m.avgQuality}/5</strong> •
                    ${escapeHtml(t('reports.colAttendance'))}: <strong>${m.attendancePct}%</strong>
                  </div>
                  <div style="font-size:12px;color:var(--ok);margin-top:4px;">${escapeHtml(m.managerNote)}</div>
                </div>
                <div class="perf-score-circle ok">${m.score}%</div>
              </div>
            `).join('') || `<div class="empty-state">${escapeHtml(t('common.noRecords'))}</div>`}
          </div>
        </section>

        <section class="panel">
          <div class="panel-header">
            <div>
              <h2 class="panel-title">${escapeHtml(t('reports.underPerformersTitle'))}</h2>
              <p class="panel-subtitle">${escapeHtml(t('reports.underPerformersSub'))}</p>
            </div>
          </div>
          <div class="panel-body">
            ${underPerformers.map((m) => `
              <div class="perf-row-card">
                <div>
                  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
                    <strong>${escapeHtml(m.name)}</strong>
                    <span class="badge badge-danger">${escapeHtml(t('departments.' + m.department))}</span>
                    ${m.attendanceToday !== 'present' ? `<span class="badge badge-warn">${escapeHtml(t('attendanceStatuses.' + m.attendanceToday))}</span>` : ''}
                  </div>
                  <div style="font-size:12.5px;color:var(--ink-secondary);">
                    ${escapeHtml(t('reports.colMissed'))}: <strong style="color:var(--danger);">${m.totalMissed}</strong> •
                    ${escapeHtml(t('reports.colLate'))}: <strong>${m.totalLate}</strong> •
                    ${escapeHtml(t('reports.colQuality'))}: <strong>★ ${m.avgQuality}/5</strong> •
                    Late Shifts: <strong>${m.lateArrivals}</strong>
                  </div>
                  <div style="font-size:12px;color:var(--danger);margin-top:4px;">${escapeHtml(m.managerNote)}</div>
                  <div class="no-print" style="margin-top:8px;">
                    <button type="button" class="btn btn-secondary btn-sm" data-edit-note="${escapeHtml(m.id)}">${escapeHtml(t('reports.addNoteBtn'))}</button>
                  </div>
                </div>
                <div class="perf-score-circle danger">${m.score}%</div>
              </div>
            `).join('') || `<div class="empty-state">${escapeHtml(t('common.noRecords'))}</div>`}
          </div>
        </section>
      </div>

      <!-- Full Staff Scorecard Table -->
      <div class="toolbar">
        <div class="filter-group">
          ${['all', 'top', 'steady', 'underperforming'].map((tr) => `
            <button type="button" class="chip ${uiFilters.reportTier === tr ? 'active' : ''}" data-rep-tier="${tr}">
              ${escapeHtml(tr === 'all' ? t('common.all') : t('perfTiers.' + tr))}
            </button>
          `).join('')}
        </div>
        <div class="filter-group">
          <select class="select-control" id="rep-dept-select" aria-label="Filter by department">
            <option value="all">${escapeHtml(t('common.category'))}: ${escapeHtml(t('common.all'))}</option>
            ${['dairy_fresh', 'billing_pos', 'floor_stock', 'produce', 'godown', 'housekeeping'].map((d) => `
              <option value="${d}" ${uiFilters.reportDept === d ? 'selected' : ''}>${escapeHtml(t('departments.' + d))}</option>
            `).join('')}
          </select>
        </div>
      </div>

      <section class="panel">
        <div class="panel-header">
          <h2 class="panel-title">${escapeHtml(t('reports.fullTableTitle'))}</h2>
        </div>
        <div class="panel-body no-pad">
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>${escapeHtml(t('reports.colStaff'))}</th>
                  <th>${escapeHtml(t('reports.colAttendance'))}</th>
                  <th>${escapeHtml(t('reports.colOnTime'))}</th>
                  <th>${escapeHtml(t('reports.colLate'))} / ${escapeHtml(t('reports.colMissed'))}</th>
                  <th>${escapeHtml(t('reports.colQuality'))}</th>
                  <th>${escapeHtml(t('reports.colScore'))}</th>
                  <th>${escapeHtml(t('reports.colNote'))}</th>
                </tr>
              </thead>
              <tbody>
                ${filteredStaff.map((m) => {
                  const barTone = m.tier === 'top' ? 'ok' : m.tier === 'steady' ? 'warn' : 'danger';
                  return `
                    <tr class="${m.tier === 'underperforming' ? 'row-highlight-danger' : ''}">
                      <td>
                        <strong>${escapeHtml(m.name)}</strong>
                        <div style="font-size:11.5px;color:var(--ink-muted);">${escapeHtml(t('departments.' + m.department))}</div>
                      </td>
                      <td class="mono">${m.attendancePct}%<div style="font-size:11px;color:var(--ink-muted);">${m.lateArrivals} late</div></td>
                      <td class="mono" style="color:var(--ok);font-weight:700;">${m.totalOnTime}/${m.totalAssigned} (${m.onTimePct}%)</td>
                      <td class="mono">
                        <span style="color:var(--warn);">${m.totalLate} late</span> •
                        <strong style="color:${m.totalMissed > 0 ? 'var(--danger)' : 'var(--ink-muted)'};">${m.totalMissed} missed</strong>
                      </td>
                      <td class="mono">★ ${m.avgQuality}</td>
                      <td>
                        <div class="score-bar-inline" style="margin-bottom:5px;">
                          <strong class="mono" style="min-width:36px;">${m.score}%</strong>
                          <div class="progress-track">
                            <div class="progress-fill ${barTone}" style="width:${m.score}%"></div>
                          </div>
                        </div>
                        ${perfTierBadge(m.tier)}
                      </td>
                      <td style="max-width:220px;">
                        <div style="font-size:12px;">${escapeHtml(m.managerNote || '—')}</div>
                        <button type="button" class="btn btn-secondary btn-sm no-print" style="margin-top:5px;" data-edit-note="${escapeHtml(m.id)}">${escapeHtml(t('reports.addNoteBtn'))}</button>
                      </td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <!-- Maintenance & Store Issue Category Breakdown -->
      <section class="panel">
        <div class="panel-header">
          <h2 class="panel-title">${escapeHtml(t('reports.issueSummaryTitle'))}</h2>
        </div>
        <div class="panel-body">
          ${issueStats.map((st) => {
            const pctOpen = Math.round((st.open / st.total) * 100);
            return `
              <div style="margin-bottom:14px;">
                <div style="display:flex;justify-content:space-between;font-size:13.5px;margin-bottom:5px;">
                  <strong>${escapeHtml(t('issueCategories.' + st.ck))}</strong>
                  <span class="mono">${st.open} Open / ${st.resolved} Resolved (Total: ${st.total})</span>
                </div>
                <div class="progress-track">
                  <div class="progress-fill ${st.open > 0 ? 'warn' : 'ok'}" style="width:${Math.max(12, pctOpen || 100)}%"></div>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </section>
    `;

    container.querySelectorAll('[data-rep-tier]').forEach((btn) => {
      btn.addEventListener('click', () => {
        uiFilters.reportTier = btn.dataset.repTier;
        renderReports(container);
      });
    });

    document.getElementById('rep-dept-select').addEventListener('change', (e) => {
      uiFilters.reportDept = e.target.value;
      renderReports(container);
    });

    container.querySelectorAll('[data-edit-note]').forEach((btn) => {
      btn.addEventListener('click', () => openManagerNoteModal(btn.dataset.editNote));
    });
  }

  function openManagerNoteModal(staffId) {
    const member = state.staff.find((s) => s.id === staffId);
    if (!member) return;
    openModal(
      `${t('reports.noteModalTitle')} — ${member.name}`,
      `
        <div class="form-field">
          <label for="f-mgr-note">${escapeHtml(t('reports.colNote'))}</label>
          <textarea id="f-mgr-note" class="textarea-control" rows="4">${escapeHtml(member.managerNote || '')}</textarea>
        </div>
      `,
      async () => {
        member.managerNote = document.getElementById('f-mgr-note').value.trim();
        await persistState();
        closeModal();
        renderAll();
        showToast(`${member.name} note saved`);
      }
    );
  }

  function exportStaffReportCsv() {
    const metrics = computeStaffMetrics();
    const headers = ['Staff ID', 'Name', 'Department', 'Attendance %', 'Late Shifts', 'Total Tasks', 'On-Time', 'Late', 'Missed/Poor', 'Avg Quality', 'Performance Score %', 'Evaluation', 'Manager Note'];
    const rows = metrics.map((m) => [
      m.id,
      m.name,
      t('departments.' + m.department),
      `${m.attendancePct}%`,
      m.lateArrivals,
      m.totalAssigned,
      m.totalOnTime,
      m.totalLate,
      m.totalMissed,
      m.avgQuality,
      `${m.score}%`,
      t('perfTiers.' + m.tier),
      m.managerNote || ''
    ]);

    const csvLines = [headers, ...rows]
      .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\r\n');

    // Prepend UTF-8 BOM so Excel renders Gujarati & Hindi scripts properly
    const blob = new Blob(['\uFEFF' + csvLines], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `supermart-staff-performance-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    showToast('CSV Report downloaded');
  }

  // ==================== VIEW 5: INVENTORY & EXPIRY ====================
  function renderInventory(container) {
    const filtered = state.inventory.filter((it) => {
      const days = daysUntilExpiry(it.expiryDate);
      if (uiFilters.invFilter === 'low' && it.stock > it.minStock) return false;
      if (uiFilters.invFilter === 'expiry' && days > 7) return false;
      if (uiFilters.invSearch.trim()) {
        const q = uiFilters.invSearch.toLowerCase();
        if (!`${it.id} ${it.name} ${it.shelf}`.toLowerCase().includes(q)) return false;
      }
      return true;
    });

    container.innerHTML = `
      <div class="toolbar">
        <div class="filter-group">
          <button type="button" class="chip ${uiFilters.invFilter === 'all' ? 'active' : ''}" data-inv-f="all">${escapeHtml(t('inventory.filterAll'))}</button>
          <button type="button" class="chip ${uiFilters.invFilter === 'low' ? 'active' : ''}" data-inv-f="low">${escapeHtml(t('inventory.filterLow'))}</button>
          <button type="button" class="chip ${uiFilters.invFilter === 'expiry' ? 'active' : ''}" data-inv-f="expiry">${escapeHtml(t('inventory.filterExpiry'))}</button>
        </div>
        <input type="search" class="input-control search-input" id="inv-search" placeholder="${escapeHtml(t('common.search'))}" value="${escapeHtml(uiFilters.invSearch)}" />
      </div>

      <section class="panel">
        <div class="panel-body no-pad">
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>${escapeHtml(t('inventory.colItem'))}</th>
                  <th>${escapeHtml(t('inventory.colCat'))}</th>
                  <th>${escapeHtml(t('inventory.colStock'))}</th>
                  <th>${escapeHtml(t('inventory.colExpiry'))}</th>
                  <th>${escapeHtml(t('inventory.colShelf'))}</th>
                  <th>${escapeHtml(t('common.actions'))}</th>
                </tr>
              </thead>
              <tbody>
                ${filtered.map((it) => {
                  const days = daysUntilExpiry(it.expiryDate);
                  const isLow = it.stock <= it.minStock;
                  return `
                    <tr class="${days <= 1 ? 'row-highlight-danger' : ''}">
                      <td>
                        <strong>${escapeHtml(it.name)}</strong>
                        <div class="mono" style="color:var(--ink-muted);font-size:11.5px;">${escapeHtml(it.id)}</div>
                      </td>
                      <td><span class="badge badge-neutral">${escapeHtml(t('inventory.' + it.category))}</span></td>
                      <td>
                        <span class="mono" style="font-weight:700;color:${isLow ? 'var(--danger)' : 'var(--ink-primary)'};">${it.stock}</span>
                        <span class="mono" style="color:var(--ink-muted);"> / ${it.minStock} ${escapeHtml(it.unit)}</span>
                        ${isLow ? `<div><span class="badge badge-warn" style="margin-top:3px;">${escapeHtml(t('kpi.lowStock'))}</span></div>` : ''}
                      </td>
                      <td>
                        <div class="mono">${escapeHtml(it.expiryDate)}</div>
                        ${days < 0
                          ? `<span class="badge badge-danger">${escapeHtml(t('inventory.expired'))}</span>`
                          : days <= 7
                            ? `<span class="badge ${days <= 2 ? 'badge-danger' : 'badge-warn'}">${days} ${escapeHtml(t('inventory.daysLeft'))}</span>`
                            : `<span class="badge badge-ok">${days} ${escapeHtml(t('inventory.daysLeft'))}</span>`
                        }
                        ${it.clearance ? `<div style="margin-top:4px;"><span class="badge badge-info">${escapeHtml(t('inventory.clearanceApplied'))}</span></div>` : ''}
                      </td>
                      <td>${escapeHtml(it.shelf)}</td>
                      <td>
                        <div style="display:flex;gap:6px;flex-wrap:wrap;">
                          <button type="button" class="btn btn-secondary btn-sm" data-inv-adj="${escapeHtml(it.id)}" data-delta="10">${escapeHtml(t('inventory.btnRestock'))}</button>
                          <button type="button" class="btn btn-secondary btn-sm" data-inv-adj="${escapeHtml(it.id)}" data-delta="-1">${escapeHtml(t('inventory.btnUseOne'))}</button>
                          ${days >= 0 && days <= 7 && !it.clearance ? `<button type="button" class="btn btn-warn-soft btn-sm" data-inv-clear="${escapeHtml(it.id)}">${escapeHtml(t('inventory.btnClearance'))}</button>` : ''}
                          ${days <= 0 ? `<button type="button" class="btn btn-danger-soft btn-sm" data-inv-waste="${escapeHtml(it.id)}">${escapeHtml(t('inventory.btnWastage'))}</button>` : ''}
                        </div>
                      </td>
                    </tr>
                  `;
                }).join('') || `<tr><td colspan="6" class="empty-state">${escapeHtml(t('common.noRecords'))}</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    `;

    container.querySelectorAll('[data-inv-f]').forEach((btn) => {
      btn.addEventListener('click', () => {
        uiFilters.invFilter = btn.dataset.invF;
        renderInventory(container);
      });
    });

    document.getElementById('inv-search').addEventListener('input', (e) => {
      uiFilters.invSearch = e.target.value;
      renderInventory(container);
    });

    container.querySelectorAll('[data-inv-adj]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const item = state.inventory.find((x) => x.id === btn.dataset.invAdj);
        if (item) {
          item.stock = Math.max(0, item.stock + Number(btn.dataset.delta));
          await persistState();
          renderAll();
        }
      });
    });

    container.querySelectorAll('[data-inv-clear]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const item = state.inventory.find((x) => x.id === btn.dataset.invClear);
        if (item) {
          item.clearance = true;
          await persistState();
          renderAll();
          showToast(t('inventory.clearanceApplied'));
        }
      });
    });

    container.querySelectorAll('[data-inv-waste]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        state.inventory = state.inventory.filter((x) => x.id !== btn.dataset.invWaste);
        await persistState();
        renderAll();
        showToast('Expired batch removed to wastage');
      });
    });
  }

  function openNewProductModal() {
    const cats = ['catDairy', 'catBakery', 'catGrocery', 'catProduce', 'catBeverages', 'catHousehold'];
    const defaultExp = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);

    openModal(
      t('inventory.newBtn'),
      `
        <div class="form-field">
          <label for="f-sku-name">${escapeHtml(t('inventory.colItem'))} *</label>
          <input id="f-sku-name" class="input-control" required placeholder="e.g. Amul Taaza Milk 1L Tetrapack" />
        </div>
        <div class="form-grid-2">
          <div class="form-field">
            <label for="f-sku-cat">${escapeHtml(t('inventory.colCat'))}</label>
            <select id="f-sku-cat" class="select-control">
              ${cats.map((c) => `<option value="${c}">${escapeHtml(t('inventory.' + c))}</option>`).join('')}
            </select>
          </div>
          <div class="form-field">
            <label for="f-sku-shelf">${escapeHtml(t('inventory.colShelf'))}</label>
            <input id="f-sku-shelf" class="input-control" value="Aisle 1 - Rack A" required />
          </div>
        </div>
        <div class="form-grid-2">
          <div class="form-field">
            <label for="f-sku-stock">Current Stock *</label>
            <input id="f-sku-stock" type="number" min="0" class="input-control" value="25" required />
          </div>
          <div class="form-field">
            <label for="f-sku-min">Min Reorder Level *</label>
            <input id="f-sku-min" type="number" min="1" class="input-control" value="15" required />
          </div>
        </div>
        <div class="form-grid-2">
          <div class="form-field">
            <label for="f-sku-unit">Unit</label>
            <input id="f-sku-unit" class="input-control" value="Pkts" />
          </div>
          <div class="form-field">
            <label for="f-sku-exp">Expiry Date *</label>
            <input id="f-sku-exp" type="date" class="input-control" value="${defaultExp}" required />
          </div>
        </div>
      `,
      async () => {
        const id = `SKU-${101 + state.inventory.length}`;
        state.inventory.unshift({
          id,
          name: document.getElementById('f-sku-name').value.trim(),
          category: document.getElementById('f-sku-cat').value,
          shelf: document.getElementById('f-sku-shelf').value.trim(),
          stock: Number(document.getElementById('f-sku-stock').value),
          minStock: Number(document.getElementById('f-sku-min').value),
          unit: document.getElementById('f-sku-unit').value.trim() || 'Units',
          expiryDate: document.getElementById('f-sku-exp').value,
          clearance: false
        });
        await persistState();
        closeModal();
        renderAll();
        showToast(`${id} added`);
      }
    );
  }

  // ==================== VIEW 6: DAILY CHECKLISTS ====================
  function renderChecklists(container) {
    const groups = ['opening', 'midday', 'closing'];

    container.innerHTML = groups.map((grp) => {
      const items = state.checklists.filter((c) => c.group === grp);
      const done = items.filter((c) => c.done).length;
      return `
        <section class="panel">
          <div class="panel-header">
            <h2 class="panel-title">${escapeHtml(t('checklists.' + grp))}</h2>
            <span class="badge ${done === items.length ? 'badge-ok' : 'badge-warn'}">${done} / ${items.length} ${escapeHtml(t('checklists.completedLabel'))}</span>
          </div>
          <div class="panel-body no-pad">
            ${items.map((item) => `
              <label class="checklist-item">
                <span class="checklist-left">
                  <input type="checkbox" data-chk-id="${escapeHtml(item.id)}" ${item.done ? 'checked' : ''} />
                  <span class="${item.done ? 'checklist-done-text' : ''}">${escapeHtml(item.text)}</span>
                </span>
                <span class="mono" style="color:var(--ink-muted);font-size:12px;">${escapeHtml(item.time || '')}</span>
              </label>
            `).join('')}
          </div>
        </section>
      `;
    }).join('');

    container.querySelectorAll('[data-chk-id]').forEach((box) => {
      box.addEventListener('change', async () => {
        const chk = state.checklists.find((c) => c.id === box.dataset.chkId);
        if (!chk) return;
        chk.done = box.checked;
        chk.time = box.checked ? new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
        await persistState();
        renderAll();
      });
    });
  }

  function openNewChecklistModal() {
    openModal(
      t('checklists.modalTitle'),
      `
        <div class="form-field">
          <label for="f-chk-grp">${escapeHtml(t('checklists.groupLabel'))}</label>
          <select id="f-chk-grp" class="select-control">
            <option value="opening">${escapeHtml(t('checklists.opening'))}</option>
            <option value="midday">${escapeHtml(t('checklists.midday'))}</option>
            <option value="closing">${escapeHtml(t('checklists.closing'))}</option>
          </select>
        </div>
        <div class="form-field">
          <label for="f-chk-text">${escapeHtml(t('checklists.itemLabel'))} *</label>
          <input id="f-chk-text" class="input-control" required placeholder="e.g. Check DG backup diesel level & emergency lights" />
        </div>
      `,
      async () => {
        state.checklists.push({
          id: `CHK-${10 + state.checklists.length + 1}`,
          group: document.getElementById('f-chk-grp').value,
          text: document.getElementById('f-chk-text').value.trim(),
          done: false,
          time: ''
        });
        await persistState();
        closeModal();
        renderAll();
      }
    );
  }

  // ==================== VIEW 7: VENDORS & RECEIVING ====================
  function renderVendors(container) {
    const statusBadge = (st) => {
      if (st === 'received') return `<span class="badge badge-ok">${escapeHtml(t('vendors.statusReceived'))}</span>`;
      if (st === 'shortage') return `<span class="badge badge-danger">${escapeHtml(t('vendors.statusShortage'))}</span>`;
      return `<span class="badge badge-warn">${escapeHtml(t('vendors.statusExpected'))}</span>`;
    };

    container.innerHTML = `
      <section class="panel">
        <div class="panel-body no-pad">
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>${escapeHtml(t('vendors.colPo'))}</th>
                  <th>${escapeHtml(t('vendors.colVendor'))}</th>
                  <th>${escapeHtml(t('vendors.colItems'))}</th>
                  <th>${escapeHtml(t('vendors.colEta'))}</th>
                  <th>${escapeHtml(t('vendors.colAmount'))}</th>
                  <th>${escapeHtml(t('common.status'))}</th>
                  <th>${escapeHtml(t('common.actions'))}</th>
                </tr>
              </thead>
              <tbody>
                ${state.vendors.map((v) => `
                  <tr>
                    <td class="mono"><strong>${escapeHtml(v.id)}</strong></td>
                    <td><strong>${escapeHtml(v.vendor)}</strong></td>
                    <td style="max-width:300px;">
                      <div>${escapeHtml(v.items)}</div>
                      ${v.note ? `<div style="font-size:12px;color:var(--ink-muted);margin-top:3px;">${escapeHtml(v.note)}</div>` : ''}
                    </td>
                    <td>${escapeHtml(v.eta)}</td>
                    <td class="mono">${escapeHtml(v.amount)}</td>
                    <td>${statusBadge(v.status)}</td>
                    <td>
                      <div style="display:flex;gap:6px;flex-wrap:wrap;">
                        ${v.status === 'expected' ? `
                          <button type="button" class="btn btn-ok-soft btn-sm" data-po-recv="${escapeHtml(v.id)}">${escapeHtml(t('vendors.btnReceiveFull'))}</button>
                          <button type="button" class="btn btn-danger-soft btn-sm" data-po-short="${escapeHtml(v.id)}">${escapeHtml(t('vendors.btnShortage'))}</button>
                        ` : '<span style="color:var(--ink-muted);font-size:12px;">GRN Logged</span>'}
                      </div>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    `;

    container.querySelectorAll('[data-po-recv]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const po = state.vendors.find((x) => x.id === btn.dataset.poRecv);
        if (po) {
          po.status = 'received';
          po.note = `Verified OK at ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
          await persistState();
          renderAll();
          showToast(`${po.id} received`);
        }
      });
    });

    container.querySelectorAll('[data-po-short]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const po = state.vendors.find((x) => x.id === btn.dataset.poShort);
        if (!po) return;
        openModal(
          `${t('vendors.btnShortage')} — ${po.id}`,
          `
            <div class="form-field">
              <label for="f-po-note">${escapeHtml(t('common.notes'))} *</label>
              <textarea id="f-po-note" class="textarea-control" rows="3" required placeholder="e.g. 6 cartons damaged / 12 units short — debit note raised"></textarea>
            </div>
          `,
          async () => {
            po.status = 'shortage';
            po.note = document.getElementById('f-po-note').value.trim();
            await persistState();
            closeModal();
            renderAll();
            showToast(`${po.id} shortage recorded`);
          }
        );
      });
    });
  }

  function openNewVendorPoModal() {
    openModal(
      t('vendors.modalTitle'),
      `
        <div class="form-field">
          <label for="f-po-vendor">${escapeHtml(t('vendors.colVendor'))} *</label>
          <input id="f-po-vendor" class="input-control" required placeholder="e.g. Balaji Snacks Wholesale" />
        </div>
        <div class="form-field">
          <label for="f-po-items">${escapeHtml(t('vendors.colItems'))} *</label>
          <input id="f-po-items" class="input-control" required placeholder="e.g. Wafer Cartons (12), Namkeen 400g (48)" />
        </div>
        <div class="form-grid-2">
          <div class="form-field">
            <label for="f-po-eta">${escapeHtml(t('vendors.colEta'))}</label>
            <input id="f-po-eta" class="input-control" value="05:30 PM Slot" />
          </div>
          <div class="form-field">
            <label for="f-po-amt">${escapeHtml(t('vendors.colAmount'))}</label>
            <input id="f-po-amt" class="input-control" value="₹11,500" />
          </div>
        </div>
      `,
      async () => {
        const id = `PO-${8841 + state.vendors.length}`;
        state.vendors.unshift({
          id,
          vendor: document.getElementById('f-po-vendor').value.trim(),
          items: document.getElementById('f-po-items').value.trim(),
          eta: document.getElementById('f-po-eta').value.trim(),
          amount: document.getElementById('f-po-amt').value.trim(),
          status: 'expected',
          note: ''
        });
        await persistState();
        closeModal();
        renderAll();
        showToast(`${id} created`);
      }
    );
  }

  // Master Render
  function renderAll() {
    renderChrome();
    const container = document.getElementById('app-content');
    if (activeView === 'dashboard') renderDashboard(container);
    else if (activeView === 'issues') renderIssues(container);
    else if (activeView === 'tasks') renderTasks(container);
    else if (activeView === 'reports') renderReports(container);
    else if (activeView === 'inventory') renderInventory(container);
    else if (activeView === 'checklists') renderChecklists(container);
    else if (activeView === 'vendors') renderVendors(container);
  }

  // Wire static shell listeners
  function bindShellEvents() {
    document.querySelectorAll('.lang-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        state.language = btn.dataset.lang;
        await persistState();
        renderAll();
      });
    });

    document.getElementById('btn-reset-demo').addEventListener('click', async () => {
      const currentLang = getLang();
      localStorage.removeItem(LOCAL_STORAGE_KEY);
      state = window.buildInitialSeedState();
      state.language = currentLang;
      await persistState();
      renderAll();
      showToast('Sample store data restored');
    });

    document.getElementById('modal-close-btn').addEventListener('click', closeModal);
    document.getElementById('modal-cancel-btn').addEventListener('click', closeModal);
    document.getElementById('modal-backdrop').addEventListener('click', (e) => {
      if (e.target.id === 'modal-backdrop') closeModal();
    });

    document.getElementById('modal-form').addEventListener('submit', (e) => {
      e.preventDefault();
      if (typeof activeModalSubmitHandler === 'function') {
        activeModalSubmitHandler();
      }
    });
  }

  async function init() {
    await loadInitialState();
    bindShellEvents();
    renderAll();
  }

  init();
})();

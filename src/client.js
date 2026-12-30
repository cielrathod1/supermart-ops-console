import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged
} from 'firebase/auth';
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  where,
  writeBatch
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

// Normalize 127.0.0.1 to localhost per Firebase Auth redirect requirement
const standaloneUrl = new URL(window.location.href);
if (standaloneUrl.hostname === '127.0.0.1') {
  standaloneUrl.hostname = 'localhost';
  window.location.replace(standaloneUrl.toString());
}

const app = initializeApp(firebaseConfig);
const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
const auth = getAuth(app);

const PRIMARY_MANAGER_EMAIL = 'cielrathod1@gmail.com';

const OperationType = {
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write'
};

function handleFirestoreError(error, operationType, path) {
  const u = auth.currentUser;
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: u ? u.uid : null,
      email: u ? u.email : null,
      emailVerified: u ? u.emailVerified : null,
      isAnonymous: u ? u.isAnonymous : null,
      tenantId: u ? u.tenantId : null,
      providerInfo: u && u.providerData
        ? u.providerData.map((p) => ({ providerId: p.providerId, email: p.email }))
        : []
    }
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  showToast('Permission / Sync error: ' + errInfo.error);
  throw new Error(JSON.stringify(errInfo));
}

function nowIso() {
  return new Date().toISOString();
}

// UI & Session State
let currentLang = 'gu';
let currentUser = null;
let userRole = 'visitor'; // 'visitor' | 'manager' | 'staff' | 'pending_staff'
let staffDirRecord = null;
let myJoinRequest = null;
let managerPreviewAsStaff = false;
let showPopupFallbackLink = window.self !== window.top;

let activeView = 'dashboard';
let activeStaffTab = 'tasks'; // 'tasks' | 'stock' | 'issues'

const seedPreview = window.buildInitialSeedState();

let storeData = {
  staff: seedPreview.staff.map((s) => ({ ...s, staffEmail: s.staffEmail || '' })),
  staffDirectory: [],
  joinRequests: [],
  issues: seedPreview.issues,
  tasks: seedPreview.tasks.map((tk) => ({ ...tk, staffName: '', assignedEmail: '', staffNote: '' })),
  inventory: seedPreview.inventory.map((it) => ({ ...it, lastUpdatedBy: '' })),
  checklists: seedPreview.checklists,
  vendors: seedPreview.vendors
};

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

let unsubHandles = [];
let activeModalSubmitHandler = null;
let toastTimer = null;

function clearListeners() {
  unsubHandles.forEach((fn) => {
    try { fn(); } catch (_e) {}
  });
  unsubHandles = [];
}

const NAV_ICONS = {
  dashboard: '<svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/></svg>',
  issues: '<svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>',
  tasks: '<svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>',
  reports: '<svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>',
  inventory: '<svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>',
  checklists: '<svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="10" y1="6" x2="21" y2="6"/><line x1="10" y1="12" x2="21" y2="12"/><line x1="10" y1="18" x2="21" y2="18"/><polyline points="3 6 4 7 6 5"/><polyline points="3 12 4 13 6 11"/><polyline points="3 18 4 19 6 17"/></svg>',
  vendors: '<svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="1" y="3" width="15" height="13"/><polygon points="16 8 20 8 23 11 23 16 16 16 16 8"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/></svg>'
};

function t(path) {
  if (path.startsWith('auth.')) {
    const key = path.slice(5);
    const dict = (window.AuthI18nExtras && window.AuthI18nExtras[currentLang]) || window.AuthI18nExtras.en;
    return dict[key] || window.AuthI18nExtras.en[key] || path;
  }
  const langObj = window.I18N[currentLang] || window.I18N.en;
  const parts = path.split('.');
  let cur = langObj;
  for (const p of parts) {
    if (cur && Object.prototype.hasOwnProperty.call(cur, p)) {
      cur = cur[p];
    } else {
      let fb = window.I18N.en;
      for (const fp of parts) fb = fb ? fb[fp] : null;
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
  }, 3000);
}

async function triggerGoogleSignIn() {
  try {
    const res = await signInWithPopup(auth, new GoogleAuthProvider());
    return res.user;
  } catch (err) {
    const code = err && err.code ? String(err.code) : '';
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/popup-closed-by-user' ||
      code === 'auth/cancelled-popup-request' ||
      code === 'auth/unauthorized-domain'
    ) {
      showPopupFallbackLink = true;
      renderApp();
    }
    showToast('Google Sign-In required to save live changes');
    return null;
  }
}

async function ensureSignedIn() {
  if (auth.currentUser) return auth.currentUser;
  return await triggerGoogleSignIn();
}

function currentActorName(user) {
  if (staffDirRecord && staffDirRecord.name) return String(staffDirRecord.name).slice(0, 100);
  if (user && String(user.email || '').trim().toLowerCase() === PRIMARY_MANAGER_EMAIL) return 'Operations Manager';
  if (user && user.displayName) return String(user.displayName).slice(0, 100);
  return 'Store Staff';
}

// Seed initial cloud store data once when Manager logs in on empty DB
async function seedFirestoreIfEmpty(managerUid) {
  try {
    const snap = await getDocs(collection(db, 'staffProfiles'));
    if (!snap.empty) return;

    const initial = window.buildInitialSeedState();
    const batch = writeBatch(db);
    const ts = nowIso();

    const staffMap = {};
    initial.staff.forEach((s) => {
      staffMap[s.id] = s;
      batch.set(doc(db, 'staffProfiles', s.id), {
        id: s.id,
        name: s.name,
        role: s.role,
        department: s.department,
        shift: s.shift,
        staffEmail: '',
        attendanceToday: s.attendanceToday,
        monthDaysPresent: Number(s.monthDaysPresent),
        monthDaysTotal: Number(s.monthDaysTotal),
        lateDaysMonth: Number(s.lateDaysMonth),
        histAssigned: Number(s.histAssigned),
        histOnTime: Number(s.histOnTime),
        histLate: Number(s.histLate),
        histMissed: Number(s.histMissed),
        histQualitySum: Number(s.histQualitySum),
        histRatedCount: Number(s.histRatedCount),
        managerNote: s.managerNote || '',
        updatedAt: ts
      });
    });

    initial.tasks.forEach((tk) => {
      const stf = staffMap[tk.staffId];
      batch.set(doc(db, 'tasks', tk.id), {
        id: tk.id,
        title: tk.title,
        section: tk.section,
        staffId: tk.staffId,
        staffName: stf ? stf.name : tk.staffId,
        assignedEmail: '',
        shift: tk.shift,
        dueTime: tk.dueTime,
        priority: tk.priority,
        status: tk.status,
        staffNote: '',
        qualityRating: Number(tk.qualityRating || 0),
        managerRemark: tk.managerRemark || '',
        updatedAt: ts
      });
    });

    initial.inventory.forEach((it) => {
      batch.set(doc(db, 'inventory', it.id), {
        id: it.id,
        name: it.name,
        category: it.category,
        stock: Number(it.stock),
        minStock: Number(it.minStock),
        unit: it.unit,
        expiryDate: it.expiryDate,
        shelf: it.shelf,
        clearance: Boolean(it.clearance),
        lastUpdatedByUid: managerUid,
        lastUpdatedByName: 'Operations Manager',
        updatedAt: ts
      });
    });

    initial.issues.forEach((iss) => {
      batch.set(doc(db, 'issues', iss.id), {
        id: iss.id,
        title: iss.title,
        description: iss.description,
        category: iss.category,
        zone: iss.zone,
        priority: iss.priority,
        status: iss.status,
        assignedTo: iss.assignedTo,
        reportedByUid: managerUid,
        reportedByName: 'Operations Manager',
        reportedAt: iss.reportedAt,
        slaTarget: iss.slaTarget,
        notes: iss.notes || '',
        updatedAt: ts
      });
    });

    initial.checklists.forEach((chk) => {
      batch.set(doc(db, 'checklists', chk.id), {
        id: chk.id,
        group: chk.group,
        text: chk.text,
        done: Boolean(chk.done),
        time: chk.time || '',
        updatedAt: ts
      });
    });

    initial.vendors.forEach((v) => {
      batch.set(doc(db, 'vendors', v.id), {
        id: v.id,
        vendor: v.vendor,
        items: v.items,
        eta: v.eta,
        amount: v.amount,
        status: v.status,
        note: v.note || '',
        updatedAt: ts
      });
    });

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'bootstrap');
  }
}

function attachManagerListeners() {
  clearListeners();

  unsubHandles.push(
    onSnapshot(
      collection(db, 'staffProfiles'),
      (snap) => {
        const docs = snap.docs.map((d) => d.data()).sort((a, b) => a.id.localeCompare(b.id));
        if (docs.length) storeData.staff = docs;
        renderApp();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'staffProfiles')
    ),
    onSnapshot(
      collection(db, 'staffDirectory'),
      (snap) => {
        storeData.staffDirectory = snap.docs.map((d) => d.data());
        renderApp();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'staffDirectory')
    ),
    onSnapshot(
      collection(db, 'joinRequests'),
      (snap) => {
        storeData.joinRequests = snap.docs.map((d) => d.data()).filter((r) => r.status === 'pending');
        renderApp();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'joinRequests')
    ),
    onSnapshot(
      collection(db, 'tasks'),
      (snap) => {
        storeData.tasks = snap.docs.map((d) => d.data()).sort((a, b) => b.id.localeCompare(a.id));
        renderApp();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'tasks')
    ),
    onSnapshot(
      collection(db, 'inventory'),
      (snap) => {
        storeData.inventory = snap.docs.map((d) => d.data()).sort((a, b) => a.id.localeCompare(b.id));
        renderApp();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'inventory')
    ),
    onSnapshot(
      collection(db, 'issues'),
      (snap) => {
        storeData.issues = snap.docs.map((d) => d.data()).sort((a, b) => b.id.localeCompare(a.id));
        renderApp();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'issues')
    ),
    onSnapshot(
      collection(db, 'checklists'),
      (snap) => {
        storeData.checklists = snap.docs.map((d) => d.data()).sort((a, b) => a.id.localeCompare(b.id));
        renderApp();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'checklists')
    ),
    onSnapshot(
      collection(db, 'vendors'),
      (snap) => {
        storeData.vendors = snap.docs.map((d) => d.data()).sort((a, b) => b.id.localeCompare(a.id));
        renderApp();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'vendors')
    )
  );
}

function attachStaffListeners(authEmail) {
  clearListeners();

  unsubHandles.push(
    onSnapshot(
      query(collection(db, 'tasks'), where('assignedEmail', '==', authEmail)),
      (snap) => {
        storeData.tasks = snap.docs.map((d) => d.data()).sort((a, b) => b.id.localeCompare(a.id));
        renderApp();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'tasks')
    ),
    onSnapshot(
      collection(db, 'inventory'),
      (snap) => {
        storeData.inventory = snap.docs.map((d) => d.data()).sort((a, b) => a.id.localeCompare(b.id));
        renderApp();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'inventory')
    ),
    onSnapshot(
      collection(db, 'issues'),
      (snap) => {
        storeData.issues = snap.docs.map((d) => d.data()).sort((a, b) => b.id.localeCompare(a.id));
        renderApp();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'issues')
    )
  );
}

function attachPendingStaffListeners(user, authEmail) {
  clearListeners();

  unsubHandles.push(
    onSnapshot(
      doc(db, 'joinRequests', user.uid),
      (snap) => {
        myJoinRequest = snap.exists() ? snap.data() : null;
        renderApp();
      },
      (err) => handleFirestoreError(err, OperationType.GET, 'joinRequests/' + user.uid)
    ),
    onSnapshot(
      doc(db, 'staffDirectory', authEmail),
      (snap) => {
        if (snap.exists() && snap.data().appRole === 'staff') {
          staffDirRecord = snap.data();
          userRole = 'staff';
          attachStaffListeners(authEmail);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, 'staffDirectory/' + authEmail)
    )
  );
}

onAuthStateChanged(auth, async (user) => {
  clearListeners();
  currentUser = user;
  staffDirRecord = null;
  myJoinRequest = null;

  if (!user) {
    userRole = 'visitor';
    storeData = {
      staff: seedPreview.staff.map((s) => ({ ...s, staffEmail: '' })),
      staffDirectory: [],
      joinRequests: [],
      issues: seedPreview.issues,
      tasks: seedPreview.tasks.map((tk) => ({ ...tk, staffName: '', assignedEmail: '', staffNote: '' })),
      inventory: seedPreview.inventory.map((it) => ({ ...it, lastUpdatedByUid: '', lastUpdatedByName: '' })),
      checklists: seedPreview.checklists,
      vendors: seedPreview.vendors
    };
    renderApp();
    return;
  }

  const authEmail = String(user.email || '').trim().toLowerCase();

  try {
    if (authEmail === PRIMARY_MANAGER_EMAIL) {
      userRole = 'manager';
      await seedFirestoreIfEmpty(user.uid);
      attachManagerListeners();
      return;
    }

    const dirSnap = await getDoc(doc(db, 'staffDirectory', authEmail));
    if (dirSnap.exists() && dirSnap.data().appRole === 'staff') {
      staffDirRecord = dirSnap.data();
      userRole = 'staff';
      attachStaffListeners(authEmail);
    } else {
      userRole = 'pending_staff';
      attachPendingStaffListeners(user, authEmail);
      renderApp();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'staffDirectory/' + authEmail);
  }
});

// Helpers
function daysUntilExpiry(dateStr) {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const target = new Date(dateStr + 'T00:00:00');
  return Math.round((target.getTime() - now.getTime()) / 86400000);
}

function priorityBadge(priority) {
  const map = { critical: 'badge-danger', high: 'badge-warn', medium: 'badge-info', low: 'badge-neutral' };
  return `<span class="badge ${map[priority] || 'badge-neutral'}">${escapeHtml(t('priorities.' + priority))}</span>`;
}

function issueStatusBadge(st) {
  const map = { open: 'badge-warn', in_progress: 'badge-info', escalated: 'badge-danger', resolved: 'badge-ok' };
  return `<span class="badge ${map[st] || 'badge-neutral'}">${escapeHtml(t('issueStatuses.' + st))}</span>`;
}

function taskStatusBadge(st) {
  if (st === 'staff_done') {
    return `<span class="badge badge-warn">${escapeHtml(t('auth.staffDoneStatus'))}</span>`;
  }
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
  const map = { top: 'badge-ok', steady: 'badge-info', underperforming: 'badge-danger' };
  return `<span class="badge ${map[tier] || 'badge-neutral'}">${escapeHtml(t('perfTiers.' + tier))}</span>`;
}

function computeStaffMetrics() {
  return storeData.staff.map((member) => {
    const liveTasks = storeData.tasks.filter((tk) => tk.staffId === member.id);
    const liveEvaluated = liveTasks.filter((tk) =>
      tk.status === 'done_on_time' || tk.status === 'done_late' || tk.status === 'missed'
    );
    const liveOnTime = liveTasks.filter((tk) => tk.status === 'done_on_time').length;
    const liveLate = liveTasks.filter((tk) => tk.status === 'done_late').length;
    const liveMissed = liveTasks.filter((tk) => tk.status === 'missed').length;

    let liveQualSum = 0;
    let liveQualCount = 0;
    liveTasks.forEach((tk) => {
      if (typeof tk.qualityRating === 'number' && tk.qualityRating > 0) {
        liveQualSum += tk.qualityRating;
        liveQualCount += 1;
      }
    });

    const totalAssigned = Number(member.histAssigned || 0) + liveTasks.length;
    const totalEvaluated = Number(member.histAssigned || 0) + liveEvaluated.length;
    const totalOnTime = Number(member.histOnTime || 0) + liveOnTime;
    const totalLate = Number(member.histLate || 0) + liveLate;
    const totalMissed = Number(member.histMissed || 0) + liveMissed;

    const ratedCount = Number(member.histRatedCount || 0) + liveQualCount;
    const avgQuality = ratedCount > 0 ? (Number(member.histQualitySum || 0) + liveQualSum) / ratedCount : 3.5;

    const onTimeRate = totalEvaluated > 0 ? totalOnTime / totalEvaluated : 0.75;
    const completionRate = totalEvaluated > 0 ? (totalOnTime + totalLate) / totalEvaluated : 0.85;
    const attendanceAdj = member.attendanceToday === 'absent' ? 0 : 1;
    const attendanceRate = (Number(member.monthDaysPresent || 0) + attendanceAdj) / (Number(member.monthDaysTotal || 27) + 1);
    const lateArrivals = Number(member.lateDaysMonth || 0) + (member.attendanceToday === 'late' ? 1 : 0);

    const rawScore =
      onTimeRate * 42 +
      completionRate * 15 +
      (avgQuality / 5) * 28 +
      attendanceRate * 15 -
      Math.min(8, totalMissed * 2.2) -
      Math.min(5, lateArrivals * 0.7);

    const score = Math.max(18, Math.min(99, Math.round(rawScore)));
    let tier = 'steady';
    if (score >= 82 && totalMissed <= 1) tier = 'top';
    else if (score < 65 || totalMissed >= 3) tier = 'underperforming';

    return {
      ...member,
      totalAssigned,
      totalOnTime,
      totalLate,
      totalMissed,
      avgQuality: Number(avgQuality.toFixed(1)),
      onTimePct: Math.round(onTimeRate * 100),
      attendancePct: Math.round(attendanceRate * 100),
      lateArrivals,
      score,
      tier
    };
  }).sort((a, b) => b.score - a.score);
}

// Modal Helpers
function openModal(title, bodyHtml, onSubmit) {
  document.getElementById('modal-title').textContent = title;
  document.getElementById('modal-body').innerHTML = bodyHtml;
  document.getElementById('modal-cancel-btn').textContent = t('common.cancel');
  document.getElementById('modal-submit-btn').textContent = t('common.save');
  activeModalSubmitHandler = onSubmit;
  document.getElementById('modal-backdrop').hidden = false;
}

function closeModal() {
  document.getElementById('modal-backdrop').hidden = true;
  activeModalSubmitHandler = null;
}

function langSwitcherHtml() {
  return `
    <div class="lang-switcher" role="group" aria-label="Language Switcher">
      <button type="button" class="lang-btn ${currentLang === 'en' ? 'active' : ''}" data-set-lang="en">English</button>
      <button type="button" class="lang-btn ${currentLang === 'hi' ? 'active' : ''}" data-set-lang="hi">हिंदी</button>
      <button type="button" class="lang-btn ${currentLang === 'gu' ? 'active' : ''}" data-set-lang="gu">ગુજરાતી</button>
    </div>
  `;
}

function bindLangButtons(root) {
  root.querySelectorAll('[data-set-lang]').forEach((btn) => {
    btn.addEventListener('click', () => {
      currentLang = btn.dataset.setLang;
      document.documentElement.lang = currentLang;
      renderApp();
    });
  });
}

// ==================== PENDING STAFF REQUEST SCREEN ====================
function renderPendingStaffScreen(root) {
  const email = currentUser ? currentUser.email : '';
  const name = currentUser ? (currentUser.displayName || email) : '';

  root.innerHTML = `
    <div class="staff-portal-shell">
      <div class="staff-header-card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
          <div>
            <div style="font-size:18px;font-weight:800;">${escapeHtml(t('auth.joinWelcome'))}</div>
            <div style="font-size:12.5px;opacity:0.85;margin-top:2px;">${escapeHtml(email)}</div>
          </div>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            ${langSwitcherHtml()}
            <button type="button" class="btn btn-secondary btn-sm" id="pending-signout-btn">${escapeHtml(t('auth.signOut'))}</button>
          </div>
        </div>
      </div>

      <section class="panel">
        <div class="panel-body">
          ${myJoinRequest ? `
            <div class="notice-banner" style="margin-bottom:0;">
              <div>
                <strong>${escapeHtml(name)}</strong>
                <div style="margin-top:4px;font-size:13.5px;">${escapeHtml(t('auth.joinWaiting'))}</div>
              </div>
            </div>
          ` : `
            <p style="margin-top:0;color:var(--ink-secondary);">${escapeHtml(t('auth.joinDesc'))}</p>
            <div class="form-field" style="margin-bottom:14px;">
              <label for="join-note-input">${escapeHtml(t('auth.joinNoteLabel'))}</label>
              <input id="join-note-input" class="input-control" value="${escapeHtml(name)}" placeholder="e.g. Ramesh Patel - Dairy Section" />
            </div>
            <button type="button" class="btn btn-primary" id="btn-send-join-req">${escapeHtml(t('auth.joinSendBtn'))}</button>
          `}
        </div>
      </section>
    </div>
  `;

  bindLangButtons(root);
  document.getElementById('pending-signout-btn').onclick = () => signOut(auth);
  const sendBtn = document.getElementById('btn-send-join-req');
  if (sendBtn) {
    sendBtn.onclick = async () => {
      const note = document.getElementById('join-note-input').value.trim();
      const authEmail = String(currentUser.email || '').trim().toLowerCase();
      try {
        await setDoc(doc(db, 'joinRequests', currentUser.uid), {
          uid: currentUser.uid,
          email: authEmail,
          displayName: String(currentUser.displayName || authEmail).slice(0, 100),
          requestedRoleNote: note.slice(0, 200),
          status: 'pending',
          createdAt: nowIso()
        });
        showToast('Request sent to Operations Manager');
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'joinRequests/' + currentUser.uid);
      }
    };
  }
}

// ==================== STAFF MOBILE PORTAL ====================
function renderStaffMobilePortal(root) {
  const actorEmail = currentUser ? String(currentUser.email || '').trim().toLowerCase() : '';
  const staffName = staffDirRecord ? staffDirRecord.name : (currentUser ? currentUser.displayName || actorEmail : 'Staff');
  const staffDept = staffDirRecord ? t('departments.' + staffDirRecord.department) : '';

  const myTasks = managerPreviewAsStaff
    ? storeData.tasks
    : storeData.tasks.filter((tk) => tk.assignedEmail === actorEmail);

  const openTasksCount = myTasks.filter((tk) => tk.status === 'pending' || tk.status === 'in_progress').length;
  const alertInvCount = storeData.inventory.filter((it) => it.stock <= it.minStock || daysUntilExpiry(it.expiryDate) <= 7).length;

  let tabContentHtml = '';

  if (activeStaffTab === 'tasks') {
    tabContentHtml = myTasks.length ? myTasks.map((tk) => `
      <div class="mobile-task-card">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;margin-bottom:8px;flex-wrap:wrap;">
          <div>
            <span class="mono" style="color:var(--ink-muted);margin-right:6px;">${escapeHtml(tk.id)}</span>
            ${priorityBadge(tk.priority)}
          </div>
          ${taskStatusBadge(tk.status)}
        </div>
        <div style="font-size:15.5px;font-weight:700;margin-bottom:6px;">${escapeHtml(tk.title)}</div>
        <div style="font-size:13px;color:var(--ink-secondary);margin-bottom:10px;">
          <strong>${escapeHtml(tk.section)}</strong> • ${escapeHtml(tk.dueTime)} (${escapeHtml(tk.shift)})
          ${managerPreviewAsStaff && tk.staffName ? ` • <em>${escapeHtml(tk.staffName)}</em>` : ''}
        </div>
        ${tk.staffNote ? `<div style="font-size:12.5px;background:var(--bg-canvas);padding:8px 10px;border-radius:8px;margin-bottom:10px;">Note: ${escapeHtml(tk.staffNote)}</div>` : ''}
        ${tk.status === 'pending' || tk.status === 'in_progress' ? `
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            ${tk.status === 'pending' ? `<button type="button" class="btn btn-secondary" data-stf-start="${escapeHtml(tk.id)}">${escapeHtml(t('auth.staffMarkStart'))}</button>` : ''}
            <button type="button" class="btn btn-primary" data-stf-done="${escapeHtml(tk.id)}">${escapeHtml(t('auth.staffMarkDone'))}</button>
          </div>
        ` : ''}
      </div>
    `).join('') : `<div class="panel"><div class="empty-state">${escapeHtml(t('common.noRecords'))}</div></div>`;
  } else if (activeStaffTab === 'stock') {
    const filteredInv = storeData.inventory.filter((it) => {
      const days = daysUntilExpiry(it.expiryDate);
      if (uiFilters.invFilter === 'low' && it.stock > it.minStock) return false;
      if (uiFilters.invFilter === 'expiry' && days > 7) return false;
      if (uiFilters.invSearch.trim()) {
        const q = uiFilters.invSearch.toLowerCase();
        if (!`${it.id} ${it.name} ${it.shelf}`.toLowerCase().includes(q)) return false;
      }
      return true;
    });

    tabContentHtml = `
      <div class="toolbar">
        <div class="filter-group">
          <button type="button" class="chip ${uiFilters.invFilter === 'all' ? 'active' : ''}" data-sinv-f="all">${escapeHtml(t('inventory.filterAll'))}</button>
          <button type="button" class="chip ${uiFilters.invFilter === 'low' ? 'active' : ''}" data-sinv-f="low">${escapeHtml(t('inventory.filterLow'))}</button>
          <button type="button" class="chip ${uiFilters.invFilter === 'expiry' ? 'active' : ''}" data-sinv-f="expiry">${escapeHtml(t('inventory.filterExpiry'))}</button>
        </div>
        <input type="search" id="staff-inv-search" class="input-control" style="flex:1;min-width:180px;" placeholder="${escapeHtml(t('common.search'))}" value="${escapeHtml(uiFilters.invSearch)}" />
      </div>

      ${filteredInv.map((it) => {
        const days = daysUntilExpiry(it.expiryDate);
        const isLow = it.stock <= it.minStock;
        return `
          <div class="mobile-task-card">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;margin-bottom:6px;">
              <div>
                <div style="font-size:15px;font-weight:700;">${escapeHtml(it.name)}</div>
                <div style="font-size:12px;color:var(--ink-muted);">${escapeHtml(it.id)} • ${escapeHtml(it.shelf)}</div>
              </div>
              <span class="badge badge-neutral">${escapeHtml(t('inventory.' + it.category))}</span>
            </div>

            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:10px 0;">
              <span class="mono" style="font-size:14px;font-weight:700;">${it.stock} / ${it.minStock} ${escapeHtml(it.unit)}</span>
              ${isLow ? `<span class="badge badge-warn">${escapeHtml(t('kpi.lowStock'))}</span>` : ''}
              ${days < 0
                ? `<span class="badge badge-danger">${escapeHtml(t('inventory.expired'))} (${escapeHtml(it.expiryDate)})</span>`
                : `<span class="badge ${days <= 3 ? 'badge-danger' : days <= 7 ? 'badge-warn' : 'badge-ok'}">Exp: ${escapeHtml(it.expiryDate)} (${days} ${escapeHtml(t('inventory.daysLeft'))})</span>`
              }
              ${it.clearance ? `<span class="badge badge-info">${escapeHtml(t('inventory.clearanceApplied'))}</span>` : ''}
            </div>

            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
              <button type="button" class="btn btn-primary btn-sm" data-edit-exp="${escapeHtml(it.id)}">${escapeHtml(t('auth.editExpiryBtn'))}</button>
              <button type="button" class="btn btn-secondary btn-sm" data-sinv-delta="10" data-id="${escapeHtml(it.id)}">+10</button>
              <button type="button" class="btn btn-secondary btn-sm" data-sinv-delta="1" data-id="${escapeHtml(it.id)}">+1</button>
              <button type="button" class="btn btn-secondary btn-sm" data-sinv-delta="-1" data-id="${escapeHtml(it.id)}">-1</button>
            </div>
          </div>
        `;
      }).join('')}
    `;
  } else {
    const activeIssues = storeData.issues.filter((i) => i.status !== 'resolved');
    tabContentHtml = `
      <div style="margin-bottom:14px;">
        <button type="button" class="btn btn-primary" id="staff-new-issue-btn" style="width:100%;padding:11px;">${escapeHtml(t('issues.newBtn'))}</button>
      </div>
      ${activeIssues.map((iss) => `
        <div class="mobile-task-card">
          <div style="display:flex;justify-content:space-between;gap:8px;margin-bottom:6px;flex-wrap:wrap;">
            <span class="mono" style="font-weight:700;">${escapeHtml(iss.id)}</span>
            <div style="display:flex;gap:5px;">
              ${priorityBadge(iss.priority)}
              ${issueStatusBadge(iss.status)}
            </div>
          </div>
          <div style="font-weight:700;font-size:15px;margin-bottom:4px;">${escapeHtml(iss.title)}</div>
          <div style="font-size:13px;color:var(--ink-secondary);margin-bottom:6px;">${escapeHtml(iss.description)}</div>
          <div style="font-size:12px;color:var(--ink-muted);">${escapeHtml(iss.zone)} • ${escapeHtml(t('issueCategories.' + iss.category))}</div>
        </div>
      `).join('')}
    `;
  }

  root.innerHTML = `
    <div class="staff-portal-shell">
      <div class="staff-header-card">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;">
          <div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <span style="font-size:18px;font-weight:800;">${escapeHtml(staffName)}</span>
              <span class="badge badge-ok">${escapeHtml(t('auth.roleStaff'))}</span>
            </div>
            <div style="font-size:12.5px;opacity:0.82;margin-top:3px;">${escapeHtml(staffDept)} ${actorEmail ? '• ' + escapeHtml(actorEmail) : ''}</div>
          </div>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            ${langSwitcherHtml()}
            ${userRole === 'manager' ? `<button type="button" class="btn btn-secondary btn-sm" id="btn-exit-staff-preview">Back to Manager View</button>` : ''}
            <button type="button" class="btn btn-secondary btn-sm" id="staff-signout-btn">${escapeHtml(t('auth.signOut'))}</button>
          </div>
        </div>
      </div>

      <div class="staff-tabs">
        <button type="button" class="staff-tab-btn ${activeStaffTab === 'tasks' ? 'active' : ''}" data-stab="tasks">
          ${escapeHtml(t('auth.staffTabTasks'))} (${openTasksCount})
        </button>
        <button type="button" class="staff-tab-btn ${activeStaffTab === 'stock' ? 'active' : ''}" data-stab="stock">
          ${escapeHtml(t('auth.staffTabStock'))} (${alertInvCount})
        </button>
        <button type="button" class="staff-tab-btn ${activeStaffTab === 'issues' ? 'active' : ''}" data-stab="issues">
          ${escapeHtml(t('auth.staffTabIssues'))}
        </button>
      </div>

      <div>${tabContentHtml}</div>
    </div>
  `;

  bindLangButtons(root);
  document.getElementById('staff-signout-btn').onclick = () => signOut(auth);
  const exitBtn = document.getElementById('btn-exit-staff-preview');
  if (exitBtn) {
    exitBtn.onclick = () => {
      managerPreviewAsStaff = false;
      renderApp();
    };
  }

  root.querySelectorAll('[data-stab]').forEach((b) => {
    b.onclick = () => {
      activeStaffTab = b.dataset.stab;
      renderApp();
    };
  });

  root.querySelectorAll('[data-stf-start]').forEach((b) => {
    b.onclick = async () => {
      const tk = storeData.tasks.find((x) => x.id === b.dataset.stfStart);
      if (!tk) return;
      try {
        await updateDoc(doc(db, 'tasks', tk.id), {
          status: 'in_progress',
          staffNote: tk.staffNote || '',
          updatedAt: nowIso()
        });
        showToast(tk.id + ' started');
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, 'tasks/' + tk.id);
      }
    };
  });

  root.querySelectorAll('[data-stf-done]').forEach((b) => {
    b.onclick = () => {
      const tk = storeData.tasks.find((x) => x.id === b.dataset.stfDone);
      if (!tk) return;
      openModal(
        `${t('auth.staffDoneModalTitle')} (${tk.id})`,
        `
          <div style="padding:10px;background:var(--bg-canvas);border-radius:8px;font-weight:600;">${escapeHtml(tk.title)}</div>
          <div class="form-field">
            <label for="f-stf-note">${escapeHtml(t('auth.staffNoteLabel'))}</label>
            <textarea id="f-stf-note" class="textarea-control" rows="3" placeholder="e.g. All packets refilled & checked...">${escapeHtml(tk.staffNote || '')}</textarea>
          </div>
        `,
        async () => {
          try {
            await updateDoc(doc(db, 'tasks', tk.id), {
              status: 'staff_done',
              staffNote: document.getElementById('f-stf-note').value.trim().slice(0, 400),
              updatedAt: nowIso()
            });
            closeModal();
            showToast('Sent to Manager for verification');
          } catch (err) {
            handleFirestoreError(err, OperationType.UPDATE, 'tasks/' + tk.id);
          }
        }
      );
    };
  });

  root.querySelectorAll('[data-sinv-f]').forEach((b) => {
    b.onclick = () => {
      uiFilters.invFilter = b.dataset.sinvF;
      renderApp();
    };
  });

  const sSearch = document.getElementById('staff-inv-search');
  if (sSearch) {
    sSearch.oninput = (e) => {
      uiFilters.invSearch = e.target.value;
      renderApp();
    };
  }

  root.querySelectorAll('[data-sinv-delta]').forEach((b) => {
    b.onclick = async () => {
      if (!currentUser) return;
      const item = storeData.inventory.find((x) => x.id === b.dataset.id);
      if (!item) return;
      const newStock = Math.max(0, Number(item.stock) + Number(b.dataset.sinvDelta));
      try {
        await updateDoc(doc(db, 'inventory', item.id), {
          stock: newStock,
          expiryDate: item.expiryDate,
          clearance: Boolean(item.clearance),
          shelf: item.shelf,
          lastUpdatedByUid: currentUser.uid,
          lastUpdatedByName: currentActorName(currentUser),
          updatedAt: nowIso()
        });
        showToast(`${item.name}: ${newStock}`);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, 'inventory/' + item.id);
      }
    };
  });

  root.querySelectorAll('[data-edit-exp]').forEach((b) => {
    b.onclick = () => openEditExpiryModal(b.dataset.editExp);
  });

  const newIssBtn = document.getElementById('staff-new-issue-btn');
  if (newIssBtn) {
    newIssBtn.onclick = openNewIssueModal;
  }
}

// Shared Modal for editing Stock Count & Expiry Date (used by both Staff Phone & Manager)
function openEditExpiryModal(skuId) {
  const item = storeData.inventory.find((x) => x.id === skuId);
  if (!item) return;

  openModal(
    `${t('auth.editExpiryModalTitle')} — ${item.name}`,
    `
      <div class="form-grid-2">
        <div class="form-field">
          <label for="f-edit-stock">${escapeHtml(t('auth.newStockLabel'))} (${escapeHtml(item.unit)}) *</label>
          <input id="f-edit-stock" type="number" min="0" max="100000" class="input-control" value="${item.stock}" required />
        </div>
        <div class="form-field">
          <label for="f-edit-exp">${escapeHtml(t('auth.newExpiryLabel'))} *</label>
          <input id="f-edit-exp" type="date" class="input-control" value="${escapeHtml(item.expiryDate)}" required />
        </div>
      </div>
      <div class="form-field">
        <label for="f-edit-shelf">${escapeHtml(t('inventory.colShelf'))}</label>
        <input id="f-edit-shelf" class="input-control" value="${escapeHtml(item.shelf)}" required />
      </div>
      <label style="display:flex;align-items:center;gap:9px;cursor:pointer;font-weight:600;font-size:13.5px;">
        <input id="f-edit-clear" type="checkbox" style="width:18px;height:18px;accent-color:var(--brand);" ${item.clearance ? 'checked' : ''} />
        <span>${escapeHtml(t('auth.clearanceToggleLabel'))}</span>
      </label>
    `,
    async () => {
      const user = await ensureSignedIn();
      if (!user) return;
      try {
        await updateDoc(doc(db, 'inventory', item.id), {
          stock: Math.max(0, Math.round(Number(document.getElementById('f-edit-stock').value))),
          expiryDate: document.getElementById('f-edit-exp').value,
          shelf: (document.getElementById('f-edit-shelf').value.trim() || 'Aisle 1').slice(0, 100),
          clearance: document.getElementById('f-edit-clear').checked,
          lastUpdatedByUid: user.uid,
          lastUpdatedByName: currentActorName(user),
          updatedAt: nowIso()
        });
        closeModal();
        showToast(`${item.name} updated`);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, 'inventory/' + item.id);
      }
    }
  );
}

// ==================== MANAGER CONSOLE RENDER ====================
function renderManagerConsole(root) {
  const openIssuesCount = storeData.issues.filter((i) => i.status !== 'resolved').length;
  const urgentIssuesCount = storeData.issues.filter((i) => i.status !== 'resolved' && (i.priority === 'critical' || i.priority === 'high')).length;
  const pendingTasksCount = storeData.tasks.filter((tk) => tk.status === 'pending' || tk.status === 'in_progress' || tk.status === 'staff_done').length;
  const staffDoneCount = storeData.tasks.filter((tk) => tk.status === 'staff_done').length;
  const staffMetrics = computeStaffMetrics();
  const underPerfCount = staffMetrics.filter((s) => s.tier === 'underperforming').length;
  const alertInvCount = storeData.inventory.filter((it) => it.stock <= it.minStock || daysUntilExpiry(it.expiryDate) <= 7).length;
  const pendingCheckCount = storeData.checklists.filter((c) => !c.done).length;
  const pendingVendorCount = storeData.vendors.filter((v) => v.status === 'expected').length;

  const navItems = [
    { id: 'dashboard', badge: storeData.joinRequests.length ? `${storeData.joinRequests.length} new` : null, urgent: storeData.joinRequests.length > 0 },
    { id: 'issues', badge: openIssuesCount, urgent: urgentIssuesCount > 0 },
    { id: 'tasks', badge: pendingTasksCount, urgent: staffDoneCount > 0 },
    { id: 'reports', badge: underPerfCount > 0 ? `${underPerfCount}!` : null, urgent: underPerfCount > 0 },
    { id: 'inventory', badge: alertInvCount, urgent: alertInvCount > 0 },
    { id: 'checklists', badge: pendingCheckCount, urgent: false },
    { id: 'vendors', badge: pendingVendorCount, urgent: false }
  ];

  root.innerHTML = `
    <div class="app-shell">
      <aside class="sidebar" aria-label="Main Navigation">
        <div class="brand-block">
          <div class="brand-mark" aria-hidden="true">SM</div>
          <div>
            <div class="brand-title">${escapeHtml(t('appName'))}</div>
            <div class="brand-subtitle">${escapeHtml(t('appRole'))}</div>
          </div>
        </div>

        <nav class="nav-list">
          ${navItems.map((item) => `
            <button type="button" class="nav-btn ${activeView === item.id ? 'active' : ''}" id="nav-${item.id}" data-view="${item.id}">
              <span class="nav-btn-left">
                ${NAV_ICONS[item.id]}
                <span>${escapeHtml(t('nav.' + item.id))}</span>
              </span>
              ${item.badge ? `<span class="nav-badge ${item.urgent ? 'urgent' : ''}">${escapeHtml(item.badge)}</span>` : ''}
            </button>
          `).join('')}
        </nav>

        <div class="sidebar-footer">
          <div class="store-status-row">
            <span>${escapeHtml(t('storeName'))}</span>
          </div>
          ${currentUser ? `
            <button type="button" class="reset-demo-btn" id="btn-preview-staff-mode" style="margin-bottom:8px;">
              Preview Staff Phone View
            </button>
          ` : ''}
        </div>
      </aside>

      <div class="main-area">
        <header class="topbar">
          <div class="topbar-title-group">
            <h1 id="page-heading">${escapeHtml(t('nav.' + activeView))}</h1>
            <p class="topbar-subtitle">${escapeHtml(t('subtitles.' + activeView))}</p>
          </div>

          <div class="topbar-controls">
            ${langSwitcherHtml()}
            ${currentUser ? `
              <span class="auth-pill">
                <span class="badge badge-ok">${escapeHtml(t('auth.roleManager'))}</span>
                <span>${escapeHtml(currentUser.email)}</span>
                <button type="button" class="btn btn-secondary btn-sm" id="mgr-signout-btn">${escapeHtml(t('auth.signOut'))}</button>
              </span>
            ` : `
              <button type="button" class="btn btn-primary" id="btn-google-signin">${escapeHtml(t('auth.signInGoogle'))}</button>
            `}
            <div id="topbar-primary-action"></div>
          </div>
        </header>

        <main class="content-wrap">
          ${!currentUser ? `
            <div class="notice-banner">
              <div><strong>Live Multi-User Sync:</strong> ${escapeHtml(t('auth.previewBanner'))}</div>
              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                <button type="button" class="btn btn-primary btn-sm" id="banner-signin-btn">${escapeHtml(t('auth.signInGoogle'))}</button>
                ${showPopupFallbackLink ? `<a class="btn btn-secondary btn-sm" href="${escapeHtml(standaloneUrl.toString())}" target="_blank" rel="noopener noreferrer">${escapeHtml(t('auth.openInBrowser'))}</a>` : ''}
              </div>
            </div>
          ` : ''}

          ${storeData.joinRequests.length > 0 ? `
            <div class="notice-banner warn">
              <div>
                <strong>${escapeHtml(t('auth.pendingReqTitle'))} (${storeData.joinRequests.length}):</strong>
                ${storeData.joinRequests.map((req) => `
                  <div style="margin-top:6px;display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
                    <span><strong>${escapeHtml(req.displayName)}</strong> (${escapeHtml(req.email)}) — <em>${escapeHtml(req.requestedRoleNote)}</em></span>
                    <button type="button" class="btn btn-primary btn-sm" data-approve-uid="${escapeHtml(req.uid)}">${escapeHtml(t('auth.approveLinkBtn'))}</button>
                  </div>
                `).join('')}
              </div>
            </div>
          ` : ''}

          <div id="app-content"></div>
        </main>
      </div>
    </div>
  `;

  bindLangButtons(root);

  root.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.onclick = () => {
      activeView = btn.dataset.view;
      renderApp();
    };
  });

  const signInBtn = document.getElementById('btn-google-signin');
  if (signInBtn) signInBtn.onclick = triggerGoogleSignIn;
  const bannerSignIn = document.getElementById('banner-signin-btn');
  if (bannerSignIn) bannerSignIn.onclick = triggerGoogleSignIn;
  const signOutBtn = document.getElementById('mgr-signout-btn');
  if (signOutBtn) signOutBtn.onclick = () => signOut(auth);
  const prevStaffBtn = document.getElementById('btn-preview-staff-mode');
  if (prevStaffBtn) {
    prevStaffBtn.onclick = () => {
      managerPreviewAsStaff = true;
      renderApp();
    };
  }

  root.querySelectorAll('[data-approve-uid]').forEach((btn) => {
    btn.onclick = () => openApproveJoinRequestModal(btn.dataset.approveUid);
  });

  // Topbar Primary CTA
  const actionWrap = document.getElementById('topbar-primary-action');
  if (activeView === 'issues' || activeView === 'dashboard') {
    actionWrap.innerHTML = `<button type="button" class="btn btn-secondary" id="top-report-issue-btn">${escapeHtml(t('issues.newBtn'))}</button>`;
    document.getElementById('top-report-issue-btn').onclick = openNewIssueModal;
  } else if (activeView === 'tasks') {
    actionWrap.innerHTML = `<button type="button" class="btn btn-primary" id="top-new-task-btn">${escapeHtml(t('tasks.newBtn'))}</button>`;
    document.getElementById('top-new-task-btn').onclick = openNewTaskModal;
  } else if (activeView === 'reports') {
    actionWrap.innerHTML = `
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button type="button" class="btn btn-secondary" id="top-print-report-btn">${escapeHtml(t('common.printReport'))}</button>
        <button type="button" class="btn btn-primary" id="top-export-csv-btn">${escapeHtml(t('common.exportCsv'))}</button>
      </div>
    `;
    document.getElementById('top-print-report-btn').onclick = () => window.print();
    document.getElementById('top-export-csv-btn').onclick = exportStaffReportCsv;
  } else if (activeView === 'inventory') {
    actionWrap.innerHTML = `<button type="button" class="btn btn-primary" id="top-new-sku-btn">${escapeHtml(t('inventory.newBtn'))}</button>`;
    document.getElementById('top-new-sku-btn').onclick = openNewProductModal;
  } else if (activeView === 'checklists') {
    actionWrap.innerHTML = `<button type="button" class="btn btn-primary" id="top-new-chk-btn">${escapeHtml(t('checklists.addBtn'))}</button>`;
    document.getElementById('top-new-chk-btn').onclick = openNewChecklistModal;
  } else if (activeView === 'vendors') {
    actionWrap.innerHTML = `<button type="button" class="btn btn-primary" id="top-new-po-btn">${escapeHtml(t('vendors.newBtn'))}</button>`;
    document.getElementById('top-new-po-btn').onclick = openNewVendorPoModal;
  }

  const content = document.getElementById('app-content');
  if (activeView === 'dashboard') renderDashboard(content);
  else if (activeView === 'issues') renderIssues(content);
  else if (activeView === 'tasks') renderTasks(content);
  else if (activeView === 'reports') renderReports(content);
  else if (activeView === 'inventory') renderInventory(content);
  else if (activeView === 'checklists') renderChecklists(content);
  else if (activeView === 'vendors') renderVendors(content);
}

// Approve Join Request Modal
function openApproveJoinRequestModal(reqUid) {
  const req = storeData.joinRequests.find((r) => r.uid === reqUid);
  if (!req) return;

  openModal(
    `${t('auth.approveLinkBtn')} — ${req.email}`,
    `
      <div style="padding:10px;background:var(--bg-canvas);border-radius:8px;font-size:13px;">
        <strong>${escapeHtml(req.displayName)}</strong> (${escapeHtml(req.email)})<br/>
        Note: ${escapeHtml(req.requestedRoleNote)}
      </div>
      <div class="form-field">
        <label for="f-link-staff-id">Select Store Staff Profile to Link</label>
        <select id="f-link-staff-id" class="select-control">
          ${storeData.staff.map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)} — ${escapeHtml(t('departments.' + s.department))}</option>`).join('')}
          <option value="__NEW__">+ Create New Staff Member (${escapeHtml(req.displayName)})</option>
        </select>
      </div>
    `,
    async () => {
      const sel = document.getElementById('f-link-staff-id').value;
      const emailLower = req.email.toLowerCase();
      const ts = nowIso();
      const batch = writeBatch(db);

      let targetStaff = null;
      if (sel === '__NEW__') {
        const newId = `STF-0${storeData.staff.length + 1}`;
        targetStaff = {
          id: newId,
          name: req.displayName.slice(0, 100),
          role: 'Floor Associate',
          department: 'floor_stock',
          shift: 'Morning (7 AM - 3 PM)',
          staffEmail: emailLower,
          attendanceToday: 'present',
          monthDaysPresent: 1,
          monthDaysTotal: 1,
          lateDaysMonth: 0,
          histAssigned: 0,
          histOnTime: 0,
          histLate: 0,
          histMissed: 0,
          histQualitySum: 0,
          histRatedCount: 0,
          managerNote: 'Linked via Staff Mobile sign-in.',
          updatedAt: ts
        };
        batch.set(doc(db, 'staffProfiles', newId), targetStaff);
      } else {
        targetStaff = storeData.staff.find((s) => s.id === sel);
        if (!targetStaff) return;
        if (targetStaff.staffEmail && targetStaff.staffEmail !== emailLower) {
          batch.delete(doc(db, 'staffDirectory', targetStaff.staffEmail));
        }
        batch.update(doc(db, 'staffProfiles', targetStaff.id), {
          staffEmail: emailLower,
          updatedAt: ts
        });
        storeData.tasks.filter((tk) => tk.staffId === targetStaff.id).forEach((tk) => {
          batch.update(doc(db, 'tasks', tk.id), {
            assignedEmail: emailLower,
            updatedAt: ts
          });
        });
      }

      batch.set(doc(db, 'staffDirectory', emailLower), {
        email: emailLower,
        staffId: targetStaff.id,
        name: targetStaff.name,
        department: targetStaff.department,
        shift: targetStaff.shift,
        appRole: 'staff',
        updatedAt: ts
      });

      batch.delete(doc(db, 'joinRequests', req.uid));

      try {
        await batch.commit();
        closeModal();
        showToast(`${targetStaff.name} linked to ${emailLower}`);
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, 'staffDirectory/' + emailLower);
      }
    }
  );
}

// Link Staff Email Modal (directly from Manager Staff Roster)
function openLinkStaffEmailModal(staffId) {
  const member = storeData.staff.find((s) => s.id === staffId);
  if (!member) return;

  openModal(
    `${t('auth.linkEmailTitle')} — ${member.name}`,
    `
      <p style="margin:0;font-size:13px;color:var(--ink-secondary);">${escapeHtml(t('auth.linkEmailHint'))}</p>
      <div class="form-field">
        <label for="f-stf-gmail">Staff Google / Gmail Address *</label>
        <input id="f-stf-gmail" type="email" class="input-control" required value="${escapeHtml(member.staffEmail || '')}" placeholder="e.g. ramesh.staff@gmail.com" />
      </div>
    `,
    async () => {
      const user = await ensureSignedIn();
      if (!user) return;
      const emailLower = document.getElementById('f-stf-gmail').value.trim().toLowerCase();
      if (!emailLower) return;

      const ts = nowIso();
      const batch = writeBatch(db);

      if (member.staffEmail && member.staffEmail !== emailLower) {
        batch.delete(doc(db, 'staffDirectory', member.staffEmail));
      }

      batch.update(doc(db, 'staffProfiles', member.id), {
        staffEmail: emailLower,
        updatedAt: ts
      });

      batch.set(doc(db, 'staffDirectory', emailLower), {
        email: emailLower,
        staffId: member.id,
        name: member.name,
        department: member.department,
        shift: member.shift,
        appRole: 'staff',
        updatedAt: ts
      });

      storeData.tasks.filter((tk) => tk.staffId === member.id).forEach((tk) => {
        batch.update(doc(db, 'tasks', tk.id), {
          assignedEmail: emailLower,
          updatedAt: ts
        });
      });

      try {
        await batch.commit();
        closeModal();
        showToast(`${member.name} -> ${emailLower} linked!`);
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, 'staffDirectory/' + emailLower);
      }
    }
  );
}

// ==================== MANAGER SUB-VIEWS ====================
function renderDashboard(container) {
  const presentCount = storeData.staff.filter((s) => s.attendanceToday !== 'absent').length;
  const lateStaffCount = storeData.staff.filter((s) => s.attendanceToday === 'late').length;
  const doneTasks = storeData.tasks.filter((tk) => tk.status === 'done_on_time' || tk.status === 'done_late').length;
  const problemTasks = storeData.tasks.filter((tk) => tk.status === 'done_late' || tk.status === 'missed').length;
  const openIssues = storeData.issues.filter((i) => i.status !== 'resolved');
  const critHighIssues = openIssues.filter((i) => i.priority === 'critical' || i.priority === 'high');
  const lowStockItems = storeData.inventory.filter((it) => it.stock <= it.minStock);
  const nearExpiryItems = storeData.inventory.filter((it) => daysUntilExpiry(it.expiryDate) <= 7);

  const staffMetrics = computeStaffMetrics();
  const topTwo = staffMetrics.filter((s) => s.tier === 'top').slice(0, 2);
  const bottomThree = staffMetrics.filter((s) => s.tier === 'underperforming').slice().reverse();

  const checklistGroups = ['opening', 'midday', 'closing'].map((grp) => {
    const items = storeData.checklists.filter((c) => c.group === grp);
    const done = items.filter((c) => c.done).length;
    const pct = items.length ? Math.round((done / items.length) * 100) : 0;
    return { grp, done, total: items.length, pct };
  });

  const urgentQueue = storeData.inventory
    .filter((it) => it.stock <= it.minStock || daysUntilExpiry(it.expiryDate) <= 5)
    .slice(0, 5);

  container.innerHTML = `
    <section class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label"><span>${escapeHtml(t('kpi.staffOnFloor'))}</span></div>
        <div class="kpi-value">${presentCount} / ${storeData.staff.length}</div>
        <div class="kpi-meta"><span class="badge ${lateStaffCount > 0 ? 'badge-warn' : 'badge-ok'}">${lateStaffCount} ${escapeHtml(t('kpi.lateCount'))}</span></div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label"><span>${escapeHtml(t('kpi.tasksToday'))}</span></div>
        <div class="kpi-value">${doneTasks} / ${storeData.tasks.length}</div>
        <div class="kpi-meta"><span class="badge ${problemTasks > 0 ? 'badge-danger' : 'badge-ok'}">${problemTasks} ${escapeHtml(t('kpi.overdueTasks'))}</span></div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label"><span>${escapeHtml(t('kpi.openIssues'))}</span></div>
        <div class="kpi-value">${openIssues.length}</div>
        <div class="kpi-meta"><span class="badge ${critHighIssues.length > 0 ? 'badge-danger' : 'badge-ok'}">${critHighIssues.length} ${escapeHtml(t('kpi.criticalIssues'))}</span></div>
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
                  <div class="action-row-title"><span class="mono" style="color:var(--ink-muted);margin-right:6px;">${escapeHtml(iss.id)}</span>${escapeHtml(iss.title)}</div>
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
                  ${escapeHtml(t('reports.colLate'))}: <strong>${stf.totalLate}</strong> • ★ ${stf.avgQuality}/5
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
                  ${escapeHtml(t('reports.colOnTime'))}: <strong>${stf.onTimePct}%</strong> • ★ ${stf.avgQuality}/5
                </div>
              </div>
              <div class="perf-score-circle ok">${stf.score}%</div>
            </div>
          `).join('')}
        </div>
      </section>
    </div>

    <div class="grid-2">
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
                      ${it.lastUpdatedByName ? `<span style="font-size:11.5px;">(${escapeHtml(it.lastUpdatedByName)})</span>` : ''}
                    </div>
                  </div>
                  <button type="button" class="btn btn-secondary btn-sm" data-dash-edit-exp="${escapeHtml(it.id)}">${escapeHtml(t('auth.editExpiryBtn'))}</button>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      </section>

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
              <div class="progress-track"><div class="progress-fill ${cg.pct === 100 ? 'ok' : 'warn'}" style="width:${cg.pct}%"></div></div>
            </div>
          `).join('')}
        </div>
      </section>
    </div>
  `;

  container.querySelectorAll('[data-goto]').forEach((btn) => {
    btn.onclick = () => { activeView = btn.dataset.goto; renderApp(); };
  });

  container.querySelectorAll('[data-quick-resolve]').forEach((btn) => {
    btn.onclick = async () => {
      const user = await ensureSignedIn();
      if (!user) return;
      try {
        await updateDoc(doc(db, 'issues', btn.dataset.quickResolve), {
          status: 'resolved',
          updatedAt: nowIso()
        });
        showToast(btn.dataset.quickResolve + ' resolved');
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, 'issues/' + btn.dataset.quickResolve);
      }
    };
  });

  container.querySelectorAll('[data-dash-edit-exp]').forEach((btn) => {
    btn.onclick = () => openEditExpiryModal(btn.dataset.dashEditExp);
  });
}

function renderIssues(container) {
  const statuses = ['all', 'open', 'in_progress', 'escalated', 'resolved'];
  const categories = ['all', 'refrigeration', 'pos_billing', 'electrical_plumbing', 'cleanliness_safety', 'shelf_equipment', 'customer_dispute', 'other'];

  const filtered = storeData.issues.filter((iss) => {
    if (uiFilters.issueStatus !== 'all' && iss.status !== uiFilters.issueStatus) return false;
    if (uiFilters.issueCategory !== 'all' && iss.category !== uiFilters.issueCategory) return false;
    if (uiFilters.issueSearch.trim()) {
      const q = uiFilters.issueSearch.toLowerCase();
      if (!`${iss.id} ${iss.title} ${iss.description} ${iss.zone} ${iss.assignedTo}`.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  container.innerHTML = `
    <div class="toolbar">
      <div class="filter-group">
        ${statuses.map((st) => `<button type="button" class="chip ${uiFilters.issueStatus === st ? 'active' : ''}" data-iss-status="${st}">${escapeHtml(st === 'all' ? t('common.all') : t('issueStatuses.' + st))}</button>`).join('')}
      </div>
      <div class="filter-group">
        <select class="select-control" id="issue-cat-select">
          ${categories.map((cat) => `<option value="${cat}" ${uiFilters.issueCategory === cat ? 'selected' : ''}>${escapeHtml(cat === 'all' ? `${t('common.category')}: ${t('common.all')}` : t('issueCategories.' + cat))}</option>`).join('')}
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
                    ${iss.reportedByName ? `<div style="font-size:11px;color:var(--ink-muted);margin-top:3px;">By: ${escapeHtml(iss.reportedByName)}</div>` : ''}
                  </td>
                  <td>
                    <div style="font-weight:600;margin-bottom:4px;">${escapeHtml(iss.zone)}</div>
                    <span class="badge badge-neutral">${escapeHtml(t('issueCategories.' + iss.category))}</span>
                  </td>
                  <td><div style="display:flex;flex-direction:column;align-items:flex-start;gap:5px;">${priorityBadge(iss.priority)}${issueStatusBadge(iss.status)}</div></td>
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

  container.querySelectorAll('[data-iss-status]').forEach((b) => {
    b.onclick = () => { uiFilters.issueStatus = b.dataset.issStatus; renderIssues(container); };
  });
  document.getElementById('issue-cat-select').onchange = (e) => { uiFilters.issueCategory = e.target.value; renderIssues(container); };
  document.getElementById('issue-search-input').oninput = (e) => { uiFilters.issueSearch = e.target.value; renderIssues(container); };
  container.querySelectorAll('[data-iss-action]').forEach((btn) => {
    btn.onclick = async () => {
      const user = await ensureSignedIn();
      if (!user) return;
      try {
        await updateDoc(doc(db, 'issues', btn.dataset.id), {
          status: btn.dataset.issAction,
          updatedAt: nowIso()
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, 'issues/' + btn.dataset.id);
      }
    };
  });
}

function openNewIssueModal() {
  const catOptions = ['refrigeration', 'pos_billing', 'electrical_plumbing', 'cleanliness_safety', 'shelf_equipment', 'customer_dispute', 'other']
    .map((c) => `<option value="${c}">${escapeHtml(t('issueCategories.' + c))}</option>`)
    .join('');

  openModal(
    t('issues.modalTitle'),
    `
      <div class="form-field">
        <label for="f-iss-title">${escapeHtml(t('issues.fieldTitle'))} *</label>
        <input id="f-iss-title" class="input-control" required placeholder="e.g. Chiller alarm / Billing printer jam" />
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
          <input id="f-iss-zone" class="input-control" required placeholder="e.g. Dairy Bay 1 / Counter 2" />
        </div>
        <div class="form-field">
          <label for="f-iss-sla">${escapeHtml(t('issues.fieldSla'))}</label>
          <input id="f-iss-sla" class="input-control" value="2 hrs" />
        </div>
      </div>
      <div class="form-field">
        <label for="f-iss-owner">${escapeHtml(t('common.assignedTo'))}</label>
        <input id="f-iss-owner" class="input-control" value="Store Maintenance / Floor Lead" />
      </div>
      <div class="form-field">
        <label for="f-iss-desc">${escapeHtml(t('issues.fieldDesc'))}</label>
        <textarea id="f-iss-desc" class="textarea-control" rows="3"></textarea>
      </div>
    `,
    async () => {
      const user = await ensureSignedIn();
      if (!user) return;
      const id = `ISS-${101 + storeData.issues.length + Math.floor(Math.random() * 90)}`;
      const nowStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      try {
        await setDoc(doc(db, 'issues', id), {
          id,
          title: document.getElementById('f-iss-title').value.trim().slice(0, 220),
          category: document.getElementById('f-iss-cat').value,
          priority: document.getElementById('f-iss-prio').value,
          zone: document.getElementById('f-iss-zone').value.trim().slice(0, 120),
          slaTarget: (document.getElementById('f-iss-sla').value.trim() || '2 hrs').slice(0, 60),
          assignedTo: document.getElementById('f-iss-owner').value.trim().slice(0, 140),
          description: document.getElementById('f-iss-desc').value.trim().slice(0, 600),
          reportedByUid: user.uid,
          reportedByName: currentActorName(user),
          status: 'open',
          reportedAt: nowStr,
          notes: '',
          updatedAt: nowIso()
        });
        closeModal();
        showToast(id + ' logged');
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'issues/' + id);
      }
    }
  );
}

function renderTasks(container) {
  const taskFilters = ['all', 'pending', 'in_progress', 'staff_done', 'done_on_time', 'done_late', 'missed'];
  const staffMap = Object.fromEntries(storeData.staff.map((s) => [s.id, s]));

  const filteredTasks = storeData.tasks.filter((tk) => {
    if (uiFilters.taskFilter !== 'all' && tk.status !== uiFilters.taskFilter) return false;
    if (uiFilters.taskStaff !== 'all' && tk.staffId !== uiFilters.taskStaff) return false;
    return true;
  });

  container.innerHTML = `
    <section class="panel">
      <div class="panel-header">
        <h2 class="panel-title">${escapeHtml(t('tasks.shiftRosterTitle'))}</h2>
      </div>
      <div class="panel-body no-pad">
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>${escapeHtml(t('tasks.staffCol'))}</th>
                <th>Phone Login Gmail</th>
                <th>${escapeHtml(t('tasks.fieldShift'))}</th>
                <th>${escapeHtml(t('common.status'))}</th>
              </tr>
            </thead>
            <tbody>
              ${storeData.staff.map((s) => `
                <tr>
                  <td><strong>${escapeHtml(s.name)}</strong><div style="font-size:12px;color:var(--ink-muted);">${escapeHtml(t('departments.' + s.department))}</div></td>
                  <td>
                    ${s.staffEmail
                      ? `<span class="badge badge-ok">${escapeHtml(s.staffEmail)}</span>`
                      : `<span style="font-size:12px;color:var(--ink-muted);">Not linked yet</span>`
                    }
                    <button type="button" class="btn btn-secondary btn-sm" style="margin-left:6px;" data-link-gmail="${escapeHtml(s.id)}">${escapeHtml(t('auth.linkEmailBtn'))}</button>
                  </td>
                  <td>${escapeHtml(s.shift)}</td>
                  <td>
                    <div style="display:flex;gap:5px;flex-wrap:wrap;">
                      ${['present', 'late', 'absent'].map((att) => `
                        <button type="button" class="btn btn-sm ${s.attendanceToday === att ? (att === 'present' ? 'btn-ok-soft' : att === 'late' ? 'btn-warn-soft' : 'btn-danger-soft') : 'btn-secondary'}" data-att-staff="${escapeHtml(s.id)}" data-att-val="${att}">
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

    <div class="toolbar">
      <div class="filter-group">
        ${taskFilters.map((tf) => `
          <button type="button" class="chip ${uiFilters.taskFilter === tf ? 'active' : ''}" data-tsk-filter="${tf}">
            ${escapeHtml(tf === 'all' ? t('common.all') : tf === 'staff_done' ? t('auth.staffDoneStatus') : t('taskStatuses.' + tf))}
          </button>
        `).join('')}
      </div>
      <select class="select-control" id="task-staff-select">
        <option value="all">${escapeHtml(t('tasks.staffCol'))}: ${escapeHtml(t('common.all'))}</option>
        ${storeData.staff.map((s) => `<option value="${escapeHtml(s.id)}" ${uiFilters.taskStaff === s.id ? 'selected' : ''}>${escapeHtml(s.name)}</option>`).join('')}
      </select>
    </div>

    <section class="panel">
      <div class="panel-header"><h2 class="panel-title">${escapeHtml(t('tasks.taskListTitle'))}</h2></div>
      <div class="panel-body no-pad">
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>${escapeHtml(t('tasks.taskCol'))}</th>
                <th>${escapeHtml(t('tasks.staffCol'))}</th>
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
                    <td class="mono">${escapeHtml(tk.id)}<div style="font-size:11px;color:var(--ink-muted);">${escapeHtml(tk.dueTime)}</div></td>
                    <td style="max-width:280px;">
                      <div style="font-weight:600;">${escapeHtml(tk.title)}</div>
                      <div style="font-size:12px;color:var(--ink-muted);">${escapeHtml(tk.section)}</div>
                      ${tk.staffNote ? `<div style="font-size:12px;color:var(--brand);margin-top:3px;">Staff Note: "${escapeHtml(tk.staffNote)}"</div>` : ''}
                    </td>
                    <td>
                      <strong>${escapeHtml(person ? person.name : tk.staffName || tk.staffId)}</strong>
                      ${tk.assignedEmail ? `<div style="font-size:11px;color:var(--ink-muted);">${escapeHtml(tk.assignedEmail)}</div>` : ''}
                    </td>
                    <td><div style="display:flex;flex-direction:column;align-items:flex-start;gap:4px;">${priorityBadge(tk.priority)}${taskStatusBadge(tk.status)}</div></td>
                    <td style="max-width:200px;">
                      ${tk.qualityRating > 0 ? `<div class="mono" style="font-weight:700;color:var(--brand);">★ ${tk.qualityRating}/5</div>` : '<span style="color:var(--ink-muted);">—</span>'}
                      ${tk.managerRemark ? `<div style="font-size:12px;color:var(--ink-secondary);">${escapeHtml(tk.managerRemark)}</div>` : ''}
                    </td>
                    <td>
                      <div style="display:flex;gap:5px;flex-wrap:wrap;">
                        <button type="button" class="btn btn-ok-soft btn-sm" data-tsk-verify="${escapeHtml(tk.id)}" data-outcome="done_on_time">${escapeHtml(t('tasks.btnOnTime'))}</button>
                        <button type="button" class="btn btn-warn-soft btn-sm" data-tsk-verify="${escapeHtml(tk.id)}" data-outcome="done_late">${escapeHtml(t('tasks.btnLate'))}</button>
                        <button type="button" class="btn btn-danger-soft btn-sm" data-tsk-verify="${escapeHtml(tk.id)}" data-outcome="missed">${escapeHtml(t('tasks.btnMissed'))}</button>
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

  container.querySelectorAll('[data-link-gmail]').forEach((btn) => {
    btn.onclick = () => openLinkStaffEmailModal(btn.dataset.linkGmail);
  });

  container.querySelectorAll('[data-att-staff]').forEach((btn) => {
    btn.onclick = async () => {
      const user = await ensureSignedIn();
      if (!user) return;
      try {
        await updateDoc(doc(db, 'staffProfiles', btn.dataset.attStaff), {
          attendanceToday: btn.dataset.attVal,
          updatedAt: nowIso()
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, 'staffProfiles/' + btn.dataset.attStaff);
      }
    };
  });

  container.querySelectorAll('[data-tsk-filter]').forEach((b) => {
    b.onclick = () => { uiFilters.taskFilter = b.dataset.tskFilter; renderTasks(container); };
  });
  document.getElementById('task-staff-select').onchange = (e) => { uiFilters.taskStaff = e.target.value; renderTasks(container); };
  container.querySelectorAll('[data-tsk-verify]').forEach((btn) => {
    btn.onclick = () => openVerifyTaskModal(btn.dataset.tskVerify, btn.dataset.outcome);
  });
}

function openVerifyTaskModal(taskId, outcome) {
  const tk = storeData.tasks.find((x) => x.id === taskId);
  if (!tk) return;
  const defaultStars = outcome === 'done_on_time' ? 5 : outcome === 'done_late' ? 3 : 1;

  openModal(
    `${t('tasks.rateModalTitle')} (${tk.id})`,
    `
      <div style="padding:10px 12px;background:var(--bg-canvas);border-radius:8px;font-size:13px;">
        <strong>${escapeHtml(tk.title)}</strong>
        ${tk.staffNote ? `<div style="margin-top:4px;color:var(--brand);">Staff Note: "${escapeHtml(tk.staffNote)}"</div>` : ''}
        <div style="margin-top:6px;">${taskStatusBadge(outcome)}</div>
      </div>
      <div class="form-field">
        <label for="f-tsk-rating">${escapeHtml(t('tasks.ratingLabel'))}</label>
        <select id="f-tsk-rating" class="select-control">
          ${[5, 4, 3, 2, 1].map((r) => `<option value="${r}" ${(tk.qualityRating || defaultStars) === r ? 'selected' : ''}>★ ${r} / 5</option>`).join('')}
        </select>
      </div>
      <div class="form-field">
        <label for="f-tsk-remark">${escapeHtml(t('tasks.managerRemark'))}</label>
        <textarea id="f-tsk-remark" class="textarea-control" rows="3">${escapeHtml(tk.managerRemark || '')}</textarea>
      </div>
    `,
    async () => {
      const user = await ensureSignedIn();
      if (!user) return;
      try {
        await updateDoc(doc(db, 'tasks', tk.id), {
          status: outcome,
          qualityRating: Number(document.getElementById('f-tsk-rating').value),
          managerRemark: document.getElementById('f-tsk-remark').value.trim().slice(0, 400),
          updatedAt: nowIso()
        });
        closeModal();
        showToast(`${tk.id} verified & rated`);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, 'tasks/' + tk.id);
      }
    }
  );
}

function openNewTaskModal() {
  const staffOpts = storeData.staff
    .map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)} ${s.staffEmail ? '(' + escapeHtml(s.staffEmail) + ')' : ''}</option>`)
    .join('');

  openModal(
    t('tasks.newTaskModalTitle'),
    `
      <div class="form-field">
        <label for="f-new-tsk-title">${escapeHtml(t('tasks.fieldTaskTitle'))} *</label>
        <input id="f-new-tsk-title" class="input-control" required placeholder="e.g. Check Dairy Chiller expiry & refill Aisle 3" />
      </div>
      <div class="form-grid-2">
        <div class="form-field">
          <label for="f-new-tsk-staff">${escapeHtml(t('tasks.staffCol'))}</label>
          <select id="f-new-tsk-staff" class="select-control">${staffOpts}</select>
        </div>
        <div class="form-field">
          <label for="f-new-tsk-sec">${escapeHtml(t('common.location'))} *</label>
          <input id="f-new-tsk-sec" class="input-control" required placeholder="e.g. Aisle 3 / Dairy Bay" />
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
          <input id="f-new-tsk-due" class="input-control" value="02:00 PM" required />
        </div>
      </div>
      <div class="form-field">
        <label for="f-new-tsk-prio">${escapeHtml(t('common.priority'))}</label>
        <select id="f-new-tsk-prio" class="select-control">
          <option value="critical">${escapeHtml(t('priorities.critical'))}</option>
          <option value="high" selected>${escapeHtml(t('priorities.high'))}</option>
          <option value="medium">${escapeHtml(t('priorities.medium'))}</option>
        </select>
      </div>
    `,
    async () => {
      const user = await ensureSignedIn();
      if (!user) return;
      const staffId = document.getElementById('f-new-tsk-staff').value;
      const stf = storeData.staff.find((s) => s.id === staffId);
      const id = `TSK-${201 + storeData.tasks.length + Math.floor(Math.random() * 90)}`;
      try {
        await setDoc(doc(db, 'tasks', id), {
          id,
          title: document.getElementById('f-new-tsk-title').value.trim().slice(0, 240),
          staffId,
          staffName: stf ? stf.name : staffId,
          assignedEmail: stf && stf.staffEmail ? stf.staffEmail.toLowerCase() : '',
          section: document.getElementById('f-new-tsk-sec').value.trim().slice(0, 120),
          shift: document.getElementById('f-new-tsk-shift').value.slice(0, 60),
          dueTime: document.getElementById('f-new-tsk-due').value.trim().slice(0, 40),
          priority: document.getElementById('f-new-tsk-prio').value,
          status: 'pending',
          staffNote: '',
          qualityRating: 0,
          managerRemark: '',
          updatedAt: nowIso()
        });
        closeModal();
        showToast(`${id} assigned — live on staff phone!`);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'tasks/' + id);
      }
    }
  );
}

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

  container.innerHTML = `
    <section class="kpi-grid">
      <div class="kpi-card"><div class="kpi-label"><span>${escapeHtml(t('reports.kpiAvgScore'))}</span></div><div class="kpi-value">${avgTeamScore}%</div></div>
      <div class="kpi-card"><div class="kpi-label"><span>${escapeHtml(t('reports.kpiTopCount'))}</span></div><div class="kpi-value" style="color:var(--ok);">${topPerformers.length}</div></div>
      <div class="kpi-card"><div class="kpi-label"><span>${escapeHtml(t('reports.kpiUnderCount'))}</span></div><div class="kpi-value" style="color:var(--danger);">${underPerformers.length}</div></div>
      <div class="kpi-card"><div class="kpi-label"><span>${escapeHtml(t('reports.kpiOnTimeRate'))}</span></div><div class="kpi-value">${avgOnTime}%</div></div>
    </section>

    <div class="grid-2">
      <section class="panel">
        <div class="panel-header"><div><h2 class="panel-title">${escapeHtml(t('reports.topPerformersTitle'))}</h2><p class="panel-subtitle">${escapeHtml(t('reports.topPerformersSub'))}</p></div></div>
        <div class="panel-body">
          ${topPerformers.map((m) => `
            <div class="perf-row-card">
              <div>
                <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px;"><strong>${escapeHtml(m.name)}</strong><span class="badge badge-ok">${escapeHtml(t('departments.' + m.department))}</span></div>
                <div style="font-size:12.5px;color:var(--ink-secondary);">${escapeHtml(t('reports.colOnTime'))}: <strong>${m.totalOnTime}/${m.totalAssigned} (${m.onTimePct}%)</strong> • ★ ${m.avgQuality}/5 • ${m.attendancePct}%</div>
                <div style="font-size:12px;color:var(--ok);margin-top:4px;">${escapeHtml(m.managerNote)}</div>
              </div>
              <div class="perf-score-circle ok">${m.score}%</div>
            </div>
          `).join('')}
        </div>
      </section>

      <section class="panel">
        <div class="panel-header"><div><h2 class="panel-title">${escapeHtml(t('reports.underPerformersTitle'))}</h2><p class="panel-subtitle">${escapeHtml(t('reports.underPerformersSub'))}</p></div></div>
        <div class="panel-body">
          ${underPerformers.map((m) => `
            <div class="perf-row-card">
              <div>
                <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px;"><strong>${escapeHtml(m.name)}</strong><span class="badge badge-danger">${escapeHtml(t('departments.' + m.department))}</span></div>
                <div style="font-size:12.5px;color:var(--ink-secondary);">${escapeHtml(t('reports.colMissed'))}: <strong style="color:var(--danger);">${m.totalMissed}</strong> • ${escapeHtml(t('reports.colLate'))}: <strong>${m.totalLate}</strong> • ★ ${m.avgQuality}/5</div>
                <div style="font-size:12px;color:var(--danger);margin-top:4px;">${escapeHtml(m.managerNote)}</div>
                <button type="button" class="btn btn-secondary btn-sm no-print" style="margin-top:6px;" data-edit-note="${escapeHtml(m.id)}">${escapeHtml(t('reports.addNoteBtn'))}</button>
              </div>
              <div class="perf-score-circle danger">${m.score}%</div>
            </div>
          `).join('')}
        </div>
      </section>
    </div>

    <section class="panel">
      <div class="panel-header"><h2 class="panel-title">${escapeHtml(t('reports.fullTableTitle'))}</h2></div>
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
              ${filteredStaff.map((m) => `
                <tr class="${m.tier === 'underperforming' ? 'row-highlight-danger' : ''}">
                  <td><strong>${escapeHtml(m.name)}</strong><div style="font-size:11.5px;color:var(--ink-muted);">${escapeHtml(t('departments.' + m.department))}</div></td>
                  <td class="mono">${m.attendancePct}% (${m.lateArrivals} late)</td>
                  <td class="mono" style="color:var(--ok);font-weight:700;">${m.totalOnTime}/${m.totalAssigned} (${m.onTimePct}%)</td>
                  <td class="mono"><span style="color:var(--warn);">${m.totalLate} late</span> • <strong style="color:${m.totalMissed ? 'var(--danger)' : 'var(--ink-muted)'};">${m.totalMissed} missed</strong></td>
                  <td class="mono">★ ${m.avgQuality}</td>
                  <td><strong class="mono">${m.score}%</strong><div>${perfTierBadge(m.tier)}</div></td>
                  <td style="max-width:220px;">
                    <div style="font-size:12px;">${escapeHtml(m.managerNote || '—')}</div>
                    <button type="button" class="btn btn-secondary btn-sm no-print" style="margin-top:4px;" data-edit-note="${escapeHtml(m.id)}">${escapeHtml(t('reports.addNoteBtn'))}</button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  `;

  container.querySelectorAll('[data-edit-note]').forEach((btn) => {
    btn.onclick = () => {
      const member = storeData.staff.find((s) => s.id === btn.dataset.editNote);
      if (!member) return;
      openModal(
        `${t('reports.noteModalTitle')} — ${member.name}`,
        `<div class="form-field"><label for="f-mgr-note">${escapeHtml(t('reports.colNote'))}</label><textarea id="f-mgr-note" class="textarea-control" rows="4">${escapeHtml(member.managerNote || '')}</textarea></div>`,
        async () => {
          const user = await ensureSignedIn();
          if (!user) return;
          try {
            await updateDoc(doc(db, 'staffProfiles', member.id), {
              managerNote: document.getElementById('f-mgr-note').value.trim().slice(0, 500),
              updatedAt: nowIso()
            });
            closeModal();
            showToast('Note saved');
          } catch (err) {
            handleFirestoreError(err, OperationType.UPDATE, 'staffProfiles/' + member.id);
          }
        }
      );
    };
  });
}

function exportStaffReportCsv() {
  const metrics = computeStaffMetrics();
  const headers = ['Staff ID', 'Name', 'Email', 'Department', 'Attendance %', 'Total Tasks', 'On-Time', 'Late', 'Missed', 'Avg Quality', 'Score %', 'Evaluation', 'Manager Note'];
  const rows = metrics.map((m) => [
    m.id, m.name, m.staffEmail || '', t('departments.' + m.department), `${m.attendancePct}%`,
    m.totalAssigned, m.totalOnTime, m.totalLate, m.totalMissed, m.avgQuality, `${m.score}%`, t('perfTiers.' + m.tier), m.managerNote || ''
  ]);
  const csv = '\uFEFF' + [headers, ...rows].map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `supermart-performance-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function renderInventory(container) {
  const filtered = storeData.inventory.filter((it) => {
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
                      <div class="mono" style="color:var(--ink-muted);font-size:11.5px;">${escapeHtml(it.id)} ${it.lastUpdatedByName ? '• ' + escapeHtml(it.lastUpdatedByName) : ''}</div>
                    </td>
                    <td><span class="badge badge-neutral">${escapeHtml(t('inventory.' + it.category))}</span></td>
                    <td>
                      <span class="mono" style="font-weight:700;color:${isLow ? 'var(--danger)' : 'var(--ink-primary)'};">${it.stock}</span>
                      <span class="mono" style="color:var(--ink-muted);"> / ${it.minStock} ${escapeHtml(it.unit)}</span>
                    </td>
                    <td>
                      <div class="mono">${escapeHtml(it.expiryDate)}</div>
                      ${days < 0
                        ? `<span class="badge badge-danger">${escapeHtml(t('inventory.expired'))}</span>`
                        : `<span class="badge ${days <= 2 ? 'badge-danger' : days <= 7 ? 'badge-warn' : 'badge-ok'}">${days} ${escapeHtml(t('inventory.daysLeft'))}</span>`
                      }
                      ${it.clearance ? `<div style="margin-top:4px;"><span class="badge badge-info">${escapeHtml(t('inventory.clearanceApplied'))}</span></div>` : ''}
                    </td>
                    <td>${escapeHtml(it.shelf)}</td>
                    <td>
                      <div style="display:flex;gap:5px;flex-wrap:wrap;">
                        <button type="button" class="btn btn-primary btn-sm" data-inv-edit-exp="${escapeHtml(it.id)}">${escapeHtml(t('auth.editExpiryBtn'))}</button>
                        ${days <= 0 ? `<button type="button" class="btn btn-danger-soft btn-sm" data-inv-waste="${escapeHtml(it.id)}">${escapeHtml(t('inventory.btnWastage'))}</button>` : ''}
                      </div>
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  `;

  container.querySelectorAll('[data-inv-f]').forEach((b) => {
    b.onclick = () => { uiFilters.invFilter = b.dataset.invF; renderInventory(container); };
  });
  document.getElementById('inv-search').oninput = (e) => { uiFilters.invSearch = e.target.value; renderInventory(container); };
  container.querySelectorAll('[data-inv-edit-exp]').forEach((b) => {
    b.onclick = () => openEditExpiryModal(b.dataset.invEditExp);
  });
  container.querySelectorAll('[data-inv-waste]').forEach((b) => {
    b.onclick = async () => {
      const user = await ensureSignedIn();
      if (!user) return;
      try {
        await deleteDoc(doc(db, 'inventory', b.dataset.invWaste));
        showToast('Removed to wastage');
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, 'inventory/' + b.dataset.invWaste);
      }
    };
  });
}

function openNewProductModal() {
  const cats = ['catDairy', 'catBakery', 'catGrocery', 'catProduce', 'catBeverages', 'catHousehold'];
  const defaultExp = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);

  openModal(
    t('inventory.newBtn'),
    `
      <div class="form-field"><label for="f-sku-name">${escapeHtml(t('inventory.colItem'))} *</label><input id="f-sku-name" class="input-control" required placeholder="e.g. Amul Taaza Milk 1L" /></div>
      <div class="form-grid-2">
        <div class="form-field"><label for="f-sku-cat">${escapeHtml(t('inventory.colCat'))}</label><select id="f-sku-cat" class="select-control">${cats.map((c) => `<option value="${c}">${escapeHtml(t('inventory.' + c))}</option>`).join('')}</select></div>
        <div class="form-field"><label for="f-sku-shelf">${escapeHtml(t('inventory.colShelf'))}</label><input id="f-sku-shelf" class="input-control" value="Aisle 1 - Rack A" required /></div>
      </div>
      <div class="form-grid-2">
        <div class="form-field"><label for="f-sku-stock">Current Stock *</label><input id="f-sku-stock" type="number" min="0" class="input-control" value="25" required /></div>
        <div class="form-field"><label for="f-sku-min">Min Reorder Level *</label><input id="f-sku-min" type="number" min="1" class="input-control" value="15" required /></div>
      </div>
      <div class="form-grid-2">
        <div class="form-field"><label for="f-sku-unit">Unit</label><input id="f-sku-unit" class="input-control" value="Pkts" /></div>
        <div class="form-field"><label for="f-sku-exp">Expiry Date *</label><input id="f-sku-exp" type="date" class="input-control" value="${defaultExp}" required /></div>
      </div>
    `,
    async () => {
      const user = await ensureSignedIn();
      if (!user) return;
      const id = `SKU-${101 + storeData.inventory.length + Math.floor(Math.random() * 90)}`;
      try {
        await setDoc(doc(db, 'inventory', id), {
          id,
          name: document.getElementById('f-sku-name').value.trim().slice(0, 180),
          category: document.getElementById('f-sku-cat').value,
          shelf: document.getElementById('f-sku-shelf').value.trim().slice(0, 100),
          stock: Math.max(0, Math.round(Number(document.getElementById('f-sku-stock').value))),
          minStock: Math.max(0, Math.round(Number(document.getElementById('f-sku-min').value))),
          unit: (document.getElementById('f-sku-unit').value.trim() || 'Units').slice(0, 30),
          expiryDate: document.getElementById('f-sku-exp').value,
          clearance: false,
          lastUpdatedByUid: user.uid,
          lastUpdatedByName: currentActorName(user),
          updatedAt: nowIso()
        });
        closeModal();
        showToast(id + ' added');
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'inventory/' + id);
      }
    }
  );
}

function renderChecklists(container) {
  container.innerHTML = ['opening', 'midday', 'closing'].map((grp) => {
    const items = storeData.checklists.filter((c) => c.group === grp);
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
    box.onchange = async () => {
      const user = await ensureSignedIn();
      if (!user) { box.checked = !box.checked; return; }
      try {
        await updateDoc(doc(db, 'checklists', box.dataset.chkId), {
          done: box.checked,
          time: box.checked ? new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '',
          updatedAt: nowIso()
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, 'checklists/' + box.dataset.chkId);
      }
    };
  });
}

function openNewChecklistModal() {
  openModal(
    t('checklists.modalTitle'),
    `
      <div class="form-field"><label for="f-chk-grp">${escapeHtml(t('checklists.groupLabel'))}</label>
        <select id="f-chk-grp" class="select-control">
          <option value="opening">${escapeHtml(t('checklists.opening'))}</option>
          <option value="midday">${escapeHtml(t('checklists.midday'))}</option>
          <option value="closing">${escapeHtml(t('checklists.closing'))}</option>
        </select>
      </div>
      <div class="form-field"><label for="f-chk-text">${escapeHtml(t('checklists.itemLabel'))} *</label><input id="f-chk-text" class="input-control" required /></div>
    `,
    async () => {
      const user = await ensureSignedIn();
      if (!user) return;
      const id = `CHK-${11 + storeData.checklists.length + Math.floor(Math.random() * 50)}`;
      try {
        await setDoc(doc(db, 'checklists', id), {
          id,
          group: document.getElementById('f-chk-grp').value,
          text: document.getElementById('f-chk-text').value.trim().slice(0, 260),
          done: false,
          time: '',
          updatedAt: nowIso()
        });
        closeModal();
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'checklists/' + id);
      }
    }
  );
}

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
              ${storeData.vendors.map((v) => `
                <tr>
                  <td class="mono"><strong>${escapeHtml(v.id)}</strong></td>
                  <td><strong>${escapeHtml(v.vendor)}</strong></td>
                  <td style="max-width:300px;"><div>${escapeHtml(v.items)}</div>${v.note ? `<div style="font-size:12px;color:var(--ink-muted);margin-top:3px;">${escapeHtml(v.note)}</div>` : ''}</td>
                  <td>${escapeHtml(v.eta)}</td>
                  <td class="mono">${escapeHtml(v.amount)}</td>
                  <td>${statusBadge(v.status)}</td>
                  <td>
                    ${v.status === 'expected' ? `
                      <div style="display:flex;gap:5px;flex-wrap:wrap;">
                        <button type="button" class="btn btn-ok-soft btn-sm" data-po-recv="${escapeHtml(v.id)}">${escapeHtml(t('vendors.btnReceiveFull'))}</button>
                        <button type="button" class="btn btn-danger-soft btn-sm" data-po-short="${escapeHtml(v.id)}">${escapeHtml(t('vendors.btnShortage'))}</button>
                      </div>
                    ` : '<span style="font-size:12px;color:var(--ink-muted);">GRN Logged</span>'}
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
    btn.onclick = async () => {
      const user = await ensureSignedIn();
      if (!user) return;
      try {
        await updateDoc(doc(db, 'vendors', btn.dataset.poRecv), {
          status: 'received',
          note: 'Verified OK',
          updatedAt: nowIso()
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, 'vendors/' + btn.dataset.poRecv);
      }
    };
  });

  container.querySelectorAll('[data-po-short]').forEach((btn) => {
    btn.onclick = () => {
      openModal(
        `${t('vendors.btnShortage')} — ${btn.dataset.poShort}`,
        `<div class="form-field"><label for="f-po-note">${escapeHtml(t('common.notes'))} *</label><textarea id="f-po-note" class="textarea-control" rows="3" required></textarea></div>`,
        async () => {
          const user = await ensureSignedIn();
          if (!user) return;
          try {
            await updateDoc(doc(db, 'vendors', btn.dataset.poShort), {
              status: 'shortage',
              note: document.getElementById('f-po-note').value.trim().slice(0, 400),
              updatedAt: nowIso()
            });
            closeModal();
          } catch (err) {
            handleFirestoreError(err, OperationType.UPDATE, 'vendors/' + btn.dataset.poShort);
          }
        }
      );
    };
  });
}

function openNewVendorPoModal() {
  openModal(
    t('vendors.modalTitle'),
    `
      <div class="form-field"><label for="f-po-vendor">${escapeHtml(t('vendors.colVendor'))} *</label><input id="f-po-vendor" class="input-control" required /></div>
      <div class="form-field"><label for="f-po-items">${escapeHtml(t('vendors.colItems'))} *</label><input id="f-po-items" class="input-control" required /></div>
      <div class="form-grid-2">
        <div class="form-field"><label for="f-po-eta">${escapeHtml(t('vendors.colEta'))}</label><input id="f-po-eta" class="input-control" value="05:30 PM Slot" /></div>
        <div class="form-field"><label for="f-po-amt">${escapeHtml(t('vendors.colAmount'))}</label><input id="f-po-amt" class="input-control" value="₹11,500" /></div>
      </div>
    `,
    async () => {
      const user = await ensureSignedIn();
      if (!user) return;
      const id = `PO-${8845 + storeData.vendors.length + Math.floor(Math.random() * 50)}`;
      try {
        await setDoc(doc(db, 'vendors', id), {
          id,
          vendor: document.getElementById('f-po-vendor').value.trim().slice(0, 160),
          items: document.getElementById('f-po-items').value.trim().slice(0, 400),
          eta: document.getElementById('f-po-eta').value.trim().slice(0, 60),
          amount: document.getElementById('f-po-amt').value.trim().slice(0, 40),
          status: 'expected',
          note: '',
          updatedAt: nowIso()
        });
        closeModal();
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'vendors/' + id);
      }
    }
  );
}

// Master Application Dispatcher
function renderApp() {
  const root = document.getElementById('app-root');
  if (!root) return;

  if (userRole === 'pending_staff') {
    renderPendingStaffScreen(root);
  } else if (userRole === 'staff' || (userRole === 'manager' && managerPreviewAsStaff)) {
    renderStaffMobilePortal(root);
  } else {
    renderManagerConsole(root);
  }
}

// Bind static modal controls
document.getElementById('modal-close-btn').onclick = closeModal;
document.getElementById('modal-cancel-btn').onclick = closeModal;
document.getElementById('modal-backdrop').onclick = (e) => {
  if (e.target.id === 'modal-backdrop') closeModal();
};
document.getElementById('modal-form').onsubmit = (e) => {
  e.preventDefault();
  if (typeof activeModalSubmitHandler === 'function') activeModalSubmitHandler();
};

renderApp();

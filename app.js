// ===== GLOBAL STATE =====
pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

const MONTHS = ['April','May','June','July','August','September','October','November','December','January','February','March'];
const MONTH_NUMS = [4,5,6,7,8,9,10,11,12,1,2,3];
const MONTH_ABBR = ['Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec','Jan','Feb','Mar'];

const state = {
  fy: '2024-25',
  gst: { gstr1: [], gstr3b: [], results: [] },
  tds: { results: [] },
  esi: {},
  pf: {},
  pt: {},
};

// Init months for ESI/PF/PT
MONTHS.forEach((m, i) => {
  state.esi[m] = { contrib: null, payment: null, contribData: null, paymentData: null };
  state.pf[m] = { contrib: null, payment: null, contribData: null, paymentData: null };
  state.pt[m] = { file: null, data: null };
});

// ===== TABS =====
document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('panel-' + btn.dataset.tab).classList.add('active');
  });
});

// Mode toggles
document.querySelectorAll('.mode-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const parent = btn.parentElement;
    parent.querySelectorAll('.mode-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    document.querySelectorAll('.mode-content').forEach(c => c.classList.remove('active'));
    document.getElementById(btn.dataset.mode).classList.add('active');
  });
});

// FY selector
document.getElementById('fySelect').addEventListener('change', e => { state.fy = e.target.value; });

// ===== TOAST =====
function showToast(msg, type = 'info') {
  const c = document.getElementById('toastContainer');
  const t = document.createElement('div');
  t.className = 'toast ' + type;
  const icons = { success: '✅', error: '❌', info: 'ℹ️' };
  t.innerHTML = `<span>${icons[type] || 'ℹ️'}</span><span>${msg}</span>`;
  c.appendChild(t);
  setTimeout(() => { t.style.opacity = '0'; setTimeout(() => t.remove(), 300); }, 4000);
}

// ===== PDF TEXT EXTRACTION =====
async function extractPDFText(file) {
  const buf = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
  let text = '';
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    text += content.items.map(it => it.str).join(' ') + '\n';
  }
  return text;
}

// ===== DATE HELPERS =====
function parseDate(str) {
  if (!str) return null;
  str = str.trim();
  // DD/MM/YYYY or DD-MM-YYYY
  let m = str.match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (m) return new Date(parseInt(m[3]), parseInt(m[2]) - 1, parseInt(m[1]));
  // YYYY-MM-DD
  m = str.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (m) return new Date(parseInt(m[1]), parseInt(m[2]) - 1, parseInt(m[3]));
  // Try native
  const d = new Date(str);
  return isNaN(d) ? null : d;
}

function formatDate(d) {
  if (!d) return 'N/A';
  return `${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')}/${d.getFullYear()}`;
}

function daysDiff(d1, d2) {
  if (!d1 || !d2) return null;
  return Math.ceil((d1 - d2) / (1000 * 60 * 60 * 24));
}

function getFYYear(fy, monthIdx) {
  // monthIdx 0-11 where 0=April
  const [startYear] = fy.split('-').map(Number);
  return monthIdx < 9 ? startYear : startYear + 1; // Apr-Dec = startYear, Jan-Mar = startYear+1
}

// ===== GST COMPLIANCE =====
// Due dates: GSTR-1 = 11th of next month, GSTR-3B = 20th of next month
function getGSTDueDate(type, monthName, fy) {
  const mIdx = MONTHS.indexOf(monthName);
  if (mIdx === -1) return null;
  const year = getFYYear(fy, mIdx);
  const monthNum = MONTH_NUMS[mIdx];
  let nextMonth = monthNum + 1;
  let nextYear = year;
  if (nextMonth > 12) { nextMonth = 1; nextYear++; }
  const day = type === 'GSTR-1' ? 11 : 20;
  return new Date(nextYear, nextMonth - 1, day);
}

function detectMonthFromText(text) {
  const t = text.toLowerCase();
  // Try "tax period" or "period" patterns
  for (let i = 0; i < MONTHS.length; i++) {
    const mLow = MONTHS[i].toLowerCase();
    const mAbbr = MONTH_ABBR[i].toLowerCase();
    if (t.includes(mLow) || new RegExp('\\b' + mAbbr + '\\b').test(t)) return MONTHS[i];
  }
  // Try month numbers like "04/2024", "04-2024"
  const pm = t.match(/(?:period|tax\s*period)[^\d]*(\d{1,2})[\/\-](\d{4})/i);
  if (pm) {
    const mn = parseInt(pm[1]);
    const idx = MONTH_NUMS.indexOf(mn);
    if (idx !== -1) return MONTHS[idx];
  }
  return null;
}

function extractARNDate(text) {
  // Look for ARN date patterns near "ARN" or "Date of ARN"
  const patterns = [
    /(?:ARN\s*Date|Date\s*of\s*ARN|ARN\s*Filing\s*Date)[:\s]*(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4})/i,
    /ARN[^0-9]*(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4})/i,
    /(?:filing\s*date|filed\s*on|date\s*of\s*filing)[:\s]*(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4})/i,
  ];
  for (const p of patterns) {
    const m = text.match(p);
    if (m) return parseDate(m[1]);
  }
  // Fallback: find any date near "ARN"
  const arnIdx = text.toLowerCase().indexOf('arn');
  if (arnIdx !== -1) {
    const nearby = text.substring(Math.max(0, arnIdx - 50), arnIdx + 200);
    const dm = nearby.match(/(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4})/);
    if (dm) return parseDate(dm[1]);
  }
  return null;
}

function extractPaymentDate(text) {
  const patterns = [
    /(?:payment\s*date|date\s*of\s*payment|paid\s*on)[:\s]*(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4})/i,
    /(?:debit\s*date|challan\s*date)[:\s]*(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4})/i,
  ];
  for (const p of patterns) {
    const m = text.match(p);
    if (m) return parseDate(m[1]);
  }
  return null;
}

function handleGSTR1Upload(event) {
  const files = Array.from(event.target.files);
  state.gst.gstr1 = files;
  renderFileList('gstr1FileList', files, 'GSTR-1');
  showToast(`${files.length} GSTR-1 file(s) loaded`, 'success');
}

function handleGSTR3BUpload(event) {
  const files = Array.from(event.target.files);
  state.gst.gstr3b = files;
  renderFileList('gstr3bFileList', files, 'GSTR-3B');
  showToast(`${files.length} GSTR-3B file(s) loaded`, 'success');
}

function renderFileList(elId, files, label) {
  const el = document.getElementById(elId);
  el.innerHTML = files.map(f => `<div class="file-info">📄 ${f.name} <span style="color:var(--text-muted); margin-left:4px;">(${(f.size/1024).toFixed(1)} KB)</span></div>`).join('');
}

async function runGSTCompliance() {
  const results = [];
  showToast('Processing GST returns...', 'info');

  // Process GSTR-1 files
  for (const file of state.gst.gstr1) {
    try {
      const text = await extractPDFText(file);
      const month = detectMonthFromText(text);
      const arnDate = extractARNDate(text);
      const dueDate = month ? getGSTDueDate('GSTR-1', month, state.fy) : null;
      const delay = arnDate && dueDate ? daysDiff(arnDate, dueDate) : null;
      results.push({
        month: month || 'Unknown', type: 'GSTR-1', taxPeriod: month || 'Unknown',
        dueDate, filingDate: arnDate, paymentDate: null,
        delay: delay && delay > 0 ? delay : 0,
        status: !arnDate ? 'Pending' : (delay > 0 ? 'Delayed' : 'On Time'),
        fileName: file.name
      });
    } catch (e) { console.error('GSTR-1 parse error:', e); }
  }

  // Process GSTR-3B files
  for (const file of state.gst.gstr3b) {
    try {
      const text = await extractPDFText(file);
      const month = detectMonthFromText(text);
      const arnDate = extractARNDate(text);
      const payDate = extractPaymentDate(text);
      const dueDate = month ? getGSTDueDate('GSTR-3B', month, state.fy) : null;
      const delay = arnDate && dueDate ? daysDiff(arnDate, dueDate) : null;
      results.push({
        month: month || 'Unknown', type: 'GSTR-3B', taxPeriod: month || 'Unknown',
        dueDate, filingDate: arnDate, paymentDate: payDate,
        delay: delay && delay > 0 ? delay : 0,
        status: !arnDate ? 'Pending' : (delay > 0 ? 'Delayed' : 'On Time'),
        fileName: file.name
      });
    } catch (e) { console.error('GSTR-3B parse error:', e); }
  }

  state.gst.results = results;
  renderGSTResults(results);
  updateDashboard();
  showToast(`GST compliance check complete — ${results.length} returns processed`, 'success');
}

function renderGSTResults(results) {
  const card = document.getElementById('gstResultsCard');
  const body = document.getElementById('gstResultsBody');
  card.style.display = 'block';
  body.innerHTML = results.map(r => `<tr>
    <td>${r.month}</td><td>${r.type}</td><td>${r.taxPeriod}</td>
    <td>${formatDate(r.dueDate)}</td><td>${formatDate(r.filingDate)}</td>
    <td>${formatDate(r.paymentDate)}</td><td>${r.delay || 0}</td>
    <td><span class="status-chip ${r.status === 'On Time' ? 'on-time' : r.status === 'Delayed' ? 'delayed' : 'pending'}">${r.status === 'On Time' ? '✅' : r.status === 'Delayed' ? '❌' : '⏳'} ${r.status}</span></td>
  </tr>`).join('');
  updateBadge('gstBadge', results);
}

// ===== GST PORTAL =====
function openGSTPortal() {
  window.open('https://services.gst.gov.in/services/login', '_blank');
  showToast('GST Portal opened in new tab. Enter captcha to login.', 'info');
}

function copyGSTCredentials() {
  const u = document.getElementById('gstUsername').value;
  const p = document.getElementById('gstPassword').value;
  if (!u || !p) { showToast('Please enter credentials first', 'error'); return; }
  navigator.clipboard.writeText(`Username: ${u}\nPassword: ${p}`).then(() => {
    showToast('Credentials copied to clipboard!', 'success');
  }).catch(() => showToast('Could not copy — please copy manually', 'error'));
}

// ===== BADGE UPDATE =====
function updateBadge(id, results) {
  const el = document.getElementById(id);
  if (!results || results.length === 0) {
    el.className = 'tab-badge pending'; el.textContent = 'Pending'; return;
  }
  const delayed = results.filter(r => r.status === 'Delayed').length;
  if (delayed > 0) { el.className = 'tab-badge err'; el.textContent = `${delayed} Late`; }
  else { el.className = 'tab-badge ok'; el.textContent = 'All OK'; }
}

// ===== TDS COMPLIANCE =====
function getTDSDueDate(quarter, fy) {
  const [sy] = fy.split('-').map(Number);
  const dues = { Q1: new Date(sy, 6, 31), Q2: new Date(sy, 9, 31), Q3: new Date(sy+1, 0, 31), Q4: new Date(sy+1, 4, 31) };
  return dues[quarter] || null;
}

function runTDSCompliance() {
  const results = [];
  ['Q1','Q2','Q3','Q4'].forEach((q, i) => {
    const dateEl = document.getElementById(`tds${q}Date`);
    const formEl = document.getElementById(`tds${q}Form`);
    const ackEl = document.getElementById(`tds${q}Ack`);
    const statusEl = document.getElementById(`tds${q}Status`);
    const filingDate = dateEl.value ? new Date(dateEl.value) : null;
    const dueDate = getTDSDueDate(q, state.fy);
    const delay = filingDate && dueDate ? daysDiff(filingDate, dueDate) : null;
    const status = !filingDate ? 'Pending' : (delay > 0 ? 'Delayed' : 'On Time');
    if (statusEl) {
      statusEl.textContent = status;
      statusEl.className = 'month-status ' + (status === 'On Time' ? 'uploaded' : status === 'Delayed' ? 'late' : 'not-uploaded');
    }
    results.push({
      quarter: q, form: formEl.value, dueDate, filingDate,
      delay: delay && delay > 0 ? delay : 0, ack: ackEl.value, status
    });
  });
  state.tds.results = results;
  renderTDSResults(results);
  updateDashboard();
  showToast('TDS compliance check complete', 'success');
}

function renderTDSResults(results) {
  document.getElementById('tdsResultsCard').style.display = 'block';
  document.getElementById('tdsResultsBody').innerHTML = results.map(r => `<tr>
    <td>${r.quarter}</td><td>${r.form}</td><td>${formatDate(r.dueDate)}</td>
    <td>${formatDate(r.filingDate)}</td><td>${r.delay || 0}</td><td>${r.ack || 'N/A'}</td>
    <td><span class="status-chip ${r.status==='On Time'?'on-time':r.status==='Delayed'?'delayed':'pending'}">${r.status==='On Time'?'✅':r.status==='Delayed'?'❌':'⏳'} ${r.status}</span></td>
  </tr>`).join('');
  updateBadge('tdsBadge', results);
}

// ===== ESI / PF / PT MONTH GRIDS =====
function renderMonthsGrid(containerId, category, showPayment = true) {
  const el = document.getElementById(containerId);
  el.innerHTML = MONTHS.map((m, i) => {
    const isTwo = showPayment;
    return `<div class="month-card" id="${category}-card-${i}">
      <div class="month-card-header">
        <span class="month-name">${m}</span>
        <span class="month-status not-uploaded" id="${category}-status-${i}">Not Uploaded</span>
      </div>
      <div class="month-upload-row">
        <label class="month-upload-btn" id="${category}-contrib-btn-${i}">
          <input type="file" accept=".pdf" onchange="handleMonthUpload(event, '${category}', ${i}, 'contrib')">
          📄 ${category === 'pt' ? 'Return PDF' : 'Contribution PDF'}
        </label>
        ${isTwo && category !== 'pt' ? `<label class="month-upload-btn" id="${category}-payment-btn-${i}">
          <input type="file" accept=".pdf" onchange="handleMonthUpload(event, '${category}', ${i}, 'payment')">
          💳 Payment PDF
        </label>` : ''}
      </div>
      <div id="${category}-files-${i}" style="margin-top:6px;"></div>
    </div>`;
  }).join('');
}

function handleMonthUpload(event, category, monthIdx, type) {
  const file = event.target.files[0];
  if (!file) return;
  const month = MONTHS[monthIdx];
  if (category === 'pt') {
    state.pt[month].file = file;
  } else {
    state[category][month][type] = file;
  }
  // Update button style
  const btnId = `${category}-${type}-btn-${monthIdx}`;
  const btn = document.getElementById(btnId);
  if (btn) btn.classList.add('has-file');
  // Update file info
  const infoEl = document.getElementById(`${category}-files-${monthIdx}`);
  const existing = infoEl.innerHTML;
  infoEl.innerHTML = (existing || '') + `<div class="file-info">📄 ${file.name.substring(0,25)}${file.name.length>25?'...':''}</div>`;
  // Update status
  const statusEl = document.getElementById(`${category}-status-${monthIdx}`);
  if (category === 'pt') {
    statusEl.textContent = 'Uploaded'; statusEl.className = 'month-status uploaded';
  } else {
    const s = state[category][month];
    if (s.contrib && s.payment) { statusEl.textContent = 'Uploaded'; statusEl.className = 'month-status uploaded'; }
    else { statusEl.textContent = 'Partial'; statusEl.className = 'month-status pending'; }
  }
  showToast(`${month} ${type} file uploaded`, 'success');
}

// Extract contribution amounts from PDF text
function extractContributions(text) {
  let employer = 0, employee = 0;
  const emprerPat = /employer['\s]*(?:contribution|share)[:\s]*(?:rs\.?|₹)?\s*([\d,]+\.?\d*)/i;
  const empeePat = /employee['\s]*(?:contribution|share)[:\s]*(?:rs\.?|₹)?\s*([\d,]+\.?\d*)/i;
  let m = text.match(emprerPat);
  if (m) employer = parseFloat(m[1].replace(/,/g, ''));
  m = text.match(empeePat);
  if (m) employee = parseFloat(m[1].replace(/,/g, ''));
  // Fallback: look for any amounts
  if (!employer && !employee) {
    const amounts = text.match(/(?:rs\.?|₹)\s*([\d,]+\.?\d*)/gi) || [];
    const nums = amounts.map(a => parseFloat(a.replace(/[^\d.]/g, ''))).filter(n => n > 0);
    if (nums.length >= 2) { employer = nums[0]; employee = nums[1]; }
    else if (nums.length === 1) { employer = nums[0]; }
  }
  return { employer, employee, total: employer + employee };
}

function extractChallanPaymentDate(text) {
  const patterns = [
    /(?:date\s*of\s*(?:payment|credit|deposit)|paid\s*on|payment\s*date|challan\s*date|credited?\s*on|deposited?\s*on|transaction\s*date|remittance\s*date)[:\s]*(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4})/i,
    /(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4})\s*(?:payment|credited|deposited)/i,
  ];
  for (const p of patterns) {
    const m = text.match(p);
    if (m) return parseDate(m[1]);
  }
  // Fallback: any date in document
  const allDates = text.match(/\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4}/g) || [];
  if (allDates.length > 0) return parseDate(allDates[allDates.length - 1]);
  return null;
}

function extractTaxAmount(text) {
  const patterns = [
    /(?:tax\s*amount|pt\s*amount|professional\s*tax|total\s*tax)[:\s]*(?:rs\.?|₹)?\s*([\d,]+\.?\d*)/i,
    /(?:amount\s*paid|total\s*(?:amount|payable))[:\s]*(?:rs\.?|₹)?\s*([\d,]+\.?\d*)/i,
  ];
  for (const p of patterns) {
    const m = text.match(p);
    if (m) return parseFloat(m[1].replace(/,/g, ''));
  }
  return 0;
}

function extractFilingDate(text) {
  const patterns = [
    /(?:filing\s*date|date\s*of\s*filing|return\s*filed\s*on|filed\s*on)[:\s]*(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4})/i,
    /(?:acknowledgement|ack)\s*.*?(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4})/i,
  ];
  for (const p of patterns) {
    const m = text.match(p);
    if (m) return parseDate(m[1]);
  }
  return null;
}

// ===== ESI COMPLIANCE =====
function getESIDueDate(monthIdx, fy) {
  const year = getFYYear(fy, monthIdx);
  const mNum = MONTH_NUMS[monthIdx];
  let nextM = mNum + 1, nextY = year;
  if (nextM > 12) { nextM = 1; nextY++; }
  return new Date(nextY, nextM - 1, 15); // 15th of next month
}

async function runESICompliance() {
  const results = [];
  showToast('Processing ESI documents...', 'info');
  for (let i = 0; i < MONTHS.length; i++) {
    const m = MONTHS[i];
    const s = state.esi[m];
    let employer = 0, employee = 0, payDate = null;
    if (s.contrib) {
      try { const t = await extractPDFText(s.contrib); const c = extractContributions(t); employer = c.employer; employee = c.employee; } catch(e) {}
    }
    if (s.payment) {
      try { const t = await extractPDFText(s.payment); payDate = extractChallanPaymentDate(t); } catch(e) {}
    }
    const dueDate = getESIDueDate(i, state.fy);
    const delay = payDate && dueDate ? daysDiff(payDate, dueDate) : null;
    const hasData = s.contrib || s.payment;
    results.push({
      month: m, employer, employee, total: employer + employee,
      dueDate, paymentDate: payDate, delay: delay && delay > 0 ? delay : 0,
      status: !hasData ? 'Pending' : (delay > 0 ? 'Delayed' : 'On Time')
    });
  }
  state.esi.results = results;
  renderESIResults(results);
  updateDashboard();
  showToast('ESI compliance check complete', 'success');
}

function renderESIResults(results) {
  document.getElementById('esiResultsCard').style.display = 'block';
  document.getElementById('esiResultsBody').innerHTML = results.map(r => `<tr>
    <td>${r.month}</td><td>₹${r.employer.toLocaleString()}</td><td>₹${r.employee.toLocaleString()}</td>
    <td>₹${r.total.toLocaleString()}</td><td>${formatDate(r.dueDate)}</td><td>${formatDate(r.paymentDate)}</td>
    <td>${r.delay||0}</td>
    <td><span class="status-chip ${r.status==='On Time'?'on-time':r.status==='Delayed'?'delayed':'pending'}">${r.status==='On Time'?'✅':r.status==='Delayed'?'❌':'⏳'} ${r.status}</span></td>
  </tr>`).join('');
  updateBadge('esiBadge', results);
}

// ===== PF COMPLIANCE =====
function getPFDueDate(monthIdx, fy) {
  return getESIDueDate(monthIdx, fy); // Same: 15th of next month
}

async function runPFCompliance() {
  const results = [];
  showToast('Processing PF documents...', 'info');
  for (let i = 0; i < MONTHS.length; i++) {
    const m = MONTHS[i];
    const s = state.pf[m];
    let employer = 0, employee = 0, payDate = null;
    if (s.contrib) {
      try { const t = await extractPDFText(s.contrib); const c = extractContributions(t); employer = c.employer; employee = c.employee; } catch(e) {}
    }
    if (s.payment) {
      try { const t = await extractPDFText(s.payment); payDate = extractChallanPaymentDate(t); } catch(e) {}
    }
    const dueDate = getPFDueDate(i, state.fy);
    const delay = payDate && dueDate ? daysDiff(payDate, dueDate) : null;
    const hasData = s.contrib || s.payment;
    results.push({
      month: m, employer, employee, total: employer + employee,
      dueDate, paymentDate: payDate, delay: delay && delay > 0 ? delay : 0,
      status: !hasData ? 'Pending' : (delay > 0 ? 'Delayed' : 'On Time')
    });
  }
  state.pf.results = results;
  renderPFResults(results);
  updateDashboard();
  showToast('PF compliance check complete', 'success');
}

function renderPFResults(results) {
  document.getElementById('pfResultsCard').style.display = 'block';
  document.getElementById('pfResultsBody').innerHTML = results.map(r => `<tr>
    <td>${r.month}</td><td>₹${r.employer.toLocaleString()}</td><td>₹${r.employee.toLocaleString()}</td>
    <td>₹${r.total.toLocaleString()}</td><td>${formatDate(r.dueDate)}</td><td>${formatDate(r.paymentDate)}</td>
    <td>${r.delay||0}</td>
    <td><span class="status-chip ${r.status==='On Time'?'on-time':r.status==='Delayed'?'delayed':'pending'}">${r.status==='On Time'?'✅':r.status==='Delayed'?'❌':'⏳'} ${r.status}</span></td>
  </tr>`).join('');
  updateBadge('pfBadge', results);
}

// ===== PT COMPLIANCE =====
function getPTDueDate(monthIdx, fy) {
  const year = getFYYear(fy, monthIdx);
  const mNum = MONTH_NUMS[monthIdx];
  // PT typically due by last day of same month or next month depending on state
  let nextM = mNum + 1, nextY = year;
  if (nextM > 12) { nextM = 1; nextY++; }
  return new Date(nextY, nextM - 1, 0); // Last day of current month
}

async function runPTCompliance() {
  const results = [];
  showToast('Processing PT returns...', 'info');
  for (let i = 0; i < MONTHS.length; i++) {
    const m = MONTHS[i];
    const s = state.pt[m];
    let taxAmt = 0, filingDate = null, payDate = null;
    if (s.file) {
      try {
        const t = await extractPDFText(s.file);
        taxAmt = extractTaxAmount(t);
        filingDate = extractFilingDate(t);
        payDate = extractChallanPaymentDate(t);
      } catch(e) {}
    }
    const dueDate = getPTDueDate(i, state.fy);
    const delay = filingDate && dueDate ? daysDiff(filingDate, dueDate) : null;
    results.push({
      month: m, taxAmount: taxAmt, dueDate, filingDate, paymentDate: payDate,
      delay: delay && delay > 0 ? delay : 0,
      status: !s.file ? 'Pending' : (delay > 0 ? 'Delayed' : 'On Time')
    });
  }
  state.pt.results = results;
  renderPTResults(results);
  updateDashboard();
  showToast('PT compliance check complete', 'success');
}

function renderPTResults(results) {
  document.getElementById('ptResultsCard').style.display = 'block';
  document.getElementById('ptResultsBody').innerHTML = results.map(r => `<tr>
    <td>${r.month}</td><td>₹${r.taxAmount.toLocaleString()}</td><td>${formatDate(r.dueDate)}</td>
    <td>${formatDate(r.filingDate)}</td><td>${formatDate(r.paymentDate)}</td>
    <td>${r.delay||0}</td>
    <td><span class="status-chip ${r.status==='On Time'?'on-time':r.status==='Delayed'?'delayed':'pending'}">${r.status==='On Time'?'✅':r.status==='Delayed'?'❌':'⏳'} ${r.status}</span></td>
  </tr>`).join('');
  updateBadge('ptBadge', results);
}

// ===== DASHBOARD UPDATE =====
function updateDashboard() {
  const gstCount = state.gst.results.length;
  const tdsCount = state.tds.results.filter(r => r.status !== 'Pending').length;
  const esiCount = (state.esi.results || []).filter(r => r.status !== 'Pending').length;
  const pfCount = (state.pf.results || []).filter(r => r.status !== 'Pending').length;
  const ptCount = (state.pt.results || []).filter(r => r.status !== 'Pending').length;

  document.getElementById('dashGstCount').textContent = `${gstCount}/24`;
  document.getElementById('dashTdsCount').textContent = `${tdsCount}/4`;
  document.getElementById('dashEsiCount').textContent = `${esiCount}/12`;
  document.getElementById('dashPfCount').textContent = `${pfCount}/12`;

  const total = gstCount + tdsCount + esiCount + pfCount + ptCount;
  const max = 24 + 4 + 12 + 12 + 12;
  const pct = max > 0 ? Math.round((total / max) * 100) : 0;
  document.getElementById('overallProgress').style.width = pct + '%';
  document.getElementById('overallPct').textContent = pct + '%';

  // Count delayed across all
  const allResults = [
    ...state.gst.results, ...state.tds.results,
    ...(state.esi.results || []), ...(state.pf.results || []), ...(state.pt.results || [])
  ];
  const delayed = allResults.filter(r => r.status === 'Delayed').length;
  const onTime = allResults.filter(r => r.status === 'On Time').length;
  const pending = allResults.filter(r => r.status === 'Pending').length;

  const summaryEl = document.getElementById('dashboardSummary');
  if (total > 0) {
    summaryEl.innerHTML = `<div style="display:flex;gap:2rem;flex-wrap:wrap;justify-content:center;padding:1rem;">
      <div class="check-result"><div class="check-dot green"></div><span>${onTime} On Time</span></div>
      <div class="check-result"><div class="check-dot red"></div><span>${delayed} Delayed</span></div>
      <div class="check-result"><div class="check-dot amber"></div><span>${pending} Pending</span></div>
    </div>`;
  }

  // Update export counts
  document.getElementById('exportGstCount').textContent = gstCount + ' processed';
  document.getElementById('exportTdsCount').textContent = tdsCount + ' processed';
  document.getElementById('exportEsiCount').textContent = esiCount + ' processed';
  document.getElementById('exportPfCount').textContent = pfCount + ' processed';
  document.getElementById('exportPtCount').textContent = ptCount + ' processed';

  const sumEl = document.getElementById('exportComplianceSummary');
  sumEl.innerHTML = `<div style="display:flex;gap:2rem;flex-wrap:wrap;">
    <div class="check-result"><div class="check-dot green"></div><span>${onTime} On Time</span></div>
    <div class="check-result"><div class="check-dot red"></div><span>${delayed} Delayed</span></div>
    <div class="check-result"><div class="check-dot amber"></div><span>${pending} Pending</span></div>
  </div>`;
}

// ===== EXCEL EXPORT =====
function exportToExcel() {
  const wb = XLSX.utils.book_new();

  // Summary sheet
  const summaryData = [
    ['Statutory Compliance Report'],
    ['Financial Year', state.fy],
    ['Generated On', new Date().toLocaleString()],
    [],
    ['Category', 'Total', 'On Time', 'Delayed', 'Pending']
  ];
  const cats = [
    ['GST', state.gst.results],
    ['TDS', state.tds.results],
    ['ESI', state.esi.results || []],
    ['PF', state.pf.results || []],
    ['PT', state.pt.results || []]
  ];
  cats.forEach(([name, data]) => {
    summaryData.push([
      name, data.length,
      data.filter(r=>r.status==='On Time').length,
      data.filter(r=>r.status==='Delayed').length,
      data.filter(r=>r.status==='Pending').length
    ]);
  });
  const summaryWs = XLSX.utils.aoa_to_sheet(summaryData);
  summaryWs['!cols'] = [{wch:20},{wch:15},{wch:12},{wch:12},{wch:12}];
  XLSX.utils.book_append_sheet(wb, summaryWs, 'Summary');

  // GST sheet
  const gstData = [['Month','Return Type','Tax Period','Due Date','Filing Date (ARN)','Payment Date','Delay (Days)','Status']];
  state.gst.results.forEach(r => gstData.push([r.month,r.type,r.taxPeriod,formatDate(r.dueDate),formatDate(r.filingDate),formatDate(r.paymentDate),r.delay||0,r.status]));
  const gstWs = XLSX.utils.aoa_to_sheet(gstData);
  gstWs['!cols'] = Array(8).fill({wch:18});
  XLSX.utils.book_append_sheet(wb, gstWs, 'GST');

  // TDS sheet
  const tdsData = [['Quarter','Form','Due Date','Filing Date','Delay (Days)','Ack No.','Status']];
  state.tds.results.forEach(r => tdsData.push([r.quarter,r.form,formatDate(r.dueDate),formatDate(r.filingDate),r.delay||0,r.ack||'N/A',r.status]));
  const tdsWs = XLSX.utils.aoa_to_sheet(tdsData);
  tdsWs['!cols'] = Array(7).fill({wch:18});
  XLSX.utils.book_append_sheet(wb, tdsWs, 'TDS');

  // ESI sheet
  const esiData = [['Month','Employer Contribution','Employee Contribution','Total','Due Date','Payment Date','Delay (Days)','Status']];
  (state.esi.results||[]).forEach(r => esiData.push([r.month,r.employer,r.employee,r.total,formatDate(r.dueDate),formatDate(r.paymentDate),r.delay||0,r.status]));
  const esiWs = XLSX.utils.aoa_to_sheet(esiData);
  esiWs['!cols'] = Array(8).fill({wch:20});
  XLSX.utils.book_append_sheet(wb, esiWs, 'ESI');

  // PF sheet
  const pfData = [['Month','Employer Contribution','Employee Contribution','Total','Due Date','Payment Date','Delay (Days)','Status']];
  (state.pf.results||[]).forEach(r => pfData.push([r.month,r.employer,r.employee,r.total,formatDate(r.dueDate),formatDate(r.paymentDate),r.delay||0,r.status]));
  const pfWs = XLSX.utils.aoa_to_sheet(pfData);
  pfWs['!cols'] = Array(8).fill({wch:20});
  XLSX.utils.book_append_sheet(wb, pfWs, 'PF');

  // PT sheet
  const ptData = [['Month','Tax Amount','Due Date','Filing Date','Payment Date','Delay (Days)','Status']];
  (state.pt.results||[]).forEach(r => ptData.push([r.month,r.taxAmount,formatDate(r.dueDate),formatDate(r.filingDate),formatDate(r.paymentDate),r.delay||0,r.status]));
  const ptWs = XLSX.utils.aoa_to_sheet(ptData);
  ptWs['!cols'] = Array(7).fill({wch:18});
  XLSX.utils.book_append_sheet(wb, ptWs, 'PT');

  XLSX.writeFile(wb, `Compliance_Report_FY_${state.fy}.xlsx`);
  showToast('Excel report exported successfully!', 'success');
}

// ===== INIT =====
renderMonthsGrid('esiMonthsGrid', 'esi', true);
renderMonthsGrid('pfMonthsGrid', 'pf', true);
renderMonthsGrid('ptMonthsGrid', 'pt', false);

// Drag-and-drop for upload zones
document.querySelectorAll('.upload-zone').forEach(zone => {
  zone.addEventListener('dragover', e => { e.preventDefault(); zone.classList.add('dragover'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('dragover'));
  zone.addEventListener('drop', e => { e.preventDefault(); zone.classList.remove('dragover'); });
});

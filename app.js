// TAMBAHKAN INI DI BARIS PALING ATAS APP.JS
const WEB_APP_URL = "https://script.google.com/macros/s/AKfycbzvtDw3a8yxtAT-OD4U84qYVhpugUXDcXbxWIg5Dcf6Ncm4bM91LQ2sG9N1prAmKsY0ow/exec";
const API_URL = 'https://script.google.com/macros/s/AKfycbzvtDw3a8yxtAT-OD4U84qYVhpugUXDcXbxWIg5Dcf6Ncm4bM91LQ2sG9N1prAmKsY0ow/exec';

// ==========================================
// 0. API CALL WRAPPER (SISTEM AUTO-RETRY KEBAL ERROR)
// ==========================================
async function apiCall(action, dataPayload = null, customPeriod = null) {
    if (typeof dakopenProgressStart === 'function') dakopenProgressStart();
    const period = customPeriod || getActivePeriod();
    const payload = { action, periode: period };
    if (dataPayload !== null) payload.data = dataPayload;

    // Analisa membaca beberapa periode dan menulis ulang sheet selisih. Beri waktu lebih
    // panjang dan JANGAN retry otomatis karena request pertama mungkin masih berjalan di server.
    const timeoutByAction = {
        analyze: 150000,
        getDatabase: 90000,
        getUniversal: 90000,
        getLaporan: 90000,
        getSelisih: 45000,
        getOpname: 45000
    };
    const timeoutMs = timeoutByAction[action] || 45000;
    const safeToRetry = ['getConfig', 'getDatabase', 'getUniversal', 'getLaporan', 'getSelisih', 'getOpname'].includes(action);
    const maxAttempts = safeToRetry ? 2 : 1;
    let lastError;

    for (let i = 0; i < maxAttempts; i++) {
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        let timedOut = false;
        const timeoutId = controller ? setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs) : null;
        try {
            const response = await fetch(API_URL, {
                method: 'POST', body: JSON.stringify(payload),
                headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                ...(controller ? { signal: controller.signal } : {})
            });
            if (!response.ok) throw new Error(`Server merespons HTTP ${response.status}`);
            const result = await response.json();
            if (!result || result.success === false) throw new Error(result?.message || 'Permintaan tidak berhasil diproses.');
            if (typeof dakopenProgressDone === 'function') dakopenProgressDone();
            return result;
        } catch (err) {
            lastError = err;
            if (i + 1 >= maxAttempts || err?.name === 'AbortError') break;
            await new Promise(resolve => setTimeout(resolve, 700 * (i + 1)));
        } finally { if (timeoutId) clearTimeout(timeoutId); }
    }
    console.error(`[API:${action}]`, lastError);
    if (lastError?.name === 'AbortError') {
        if (action === 'analyze') throw new Error('Analisa membutuhkan waktu lebih lama dari batas tunggu. Jangan klik Jalankan Analisa berulang kali. Periksa apakah proses sudah selesai, lalu coba lagi setelah beberapa saat.');
        throw new Error('Permintaan melewati batas waktu. Periksa koneksi dan coba kembali.');
    }
    if (typeof dakopenProgressDone === 'function') dakopenProgressDone();
    throw new Error(lastError?.message || 'Koneksi ke server gagal.');
}

// ALL-TIME DATA CENTER: dashboard agregat dan pencarian server-side berpaginasi.
window.atm129AllTime = (() => {
    let page=1, lastQuery='', lastType='GL', totalPages=0, searchTimer=null, requestSeq=0;
    const fmt=n=>new Intl.NumberFormat('id-ID').format(Number(n)||0);
    const safe=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    async function refresh(){
        const host=document.getElementById('allTimeCenter'); if(!host)return;
        host.classList.add('is-loading');
        try{
            const result=await apiCall('getAllTimeSummary',null,'000000'); const d=result.data||{};
            ['GL','EJ','Cases','Open','Closed','Verify'].forEach((k,i)=>{const ids=['atGL','atEJ','atCases','atOpen','atClosed','atVerify'];const vals=[d.gl,d.ej,d.selisih,d.openCases,d.closedCases,d.verify];const el=document.getElementById(ids[i]);if(el)el.textContent=fmt(vals[i]);});
            const meta=document.getElementById('atMeta'); if(meta)meta.textContent=`${fmt(d.sourceSheets)} sheet data · resolusi ${Number(d.resolutionRate||0).toLocaleString('id-ID')}%`;
            const months=document.getElementById('atMonths'); if(months){const recent=(d.months||[]).slice(-12).reverse();months.innerHTML=recent.length?recent.map(m=>`<div class="at-month-row" role="button" tabindex="0" title="Klik untuk pindah ke periode ${safe(m.period.slice(0,2)+'/'+m.period.slice(2))}" onclick="drillDownPeriod('${safe(m.period)}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();drillDownPeriod('${safe(m.period)}');}"><span>${safe(m.period.slice(0,2)+'/'+m.period.slice(2))}</span><span class="at-month-bar"><i style="width:${Math.max(2,Math.min(100,(m.gl+m.ej)/Math.max(1,...recent.map(x=>x.gl+x.ej))*100))}%"></i></span><b>${fmt(m.gl+m.ej)}</b><small>GL ${fmt(m.gl)} · EJ ${fmt(m.ej)}</small></div>`).join(''):'<span class="text-muted small">Belum ada histori.</span>';}
            const ranking=document.getElementById('atAtmRanking');if(ranking)ranking.innerHTML=(d.atmCases||[]).length?d.atmCases.map(a=>`<div class="at-rank-row" role="button" tabindex="0" title="Klik untuk filter Analisa AI pada mesin ${safe(a.atm)}" onclick="drillDownAtm('${safe(a.atm)}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();drillDownAtm('${safe(a.atm)}');}"><b>${safe(a.atm)}</b><span>${fmt(a.open)} terbuka</span><small>${fmt(a.total)} kasus</small></div>`).join(''):'<span class="text-muted small">Belum ada kasus.</span>';
            host.dataset.loaded='1'; host.classList.remove('is-loading');
        }catch(e){host.classList.remove('is-loading');const meta=document.getElementById('atMeta');if(meta)meta.textContent='Ringkasan gagal dimuat: '+(e.message||'periksa koneksi');console.error('All-time summary:',e);}
    }
    async function search(direction=1, next=false){
        const q=(document.getElementById('atQuery')?.value||'').trim();
        const type=document.getElementById('atType')?.value||'GL';
        if(next) page=Math.min(totalPages||1,page+1); else if(direction<0) page=Math.max(1,page-1); else page=1;
        lastQuery=q; lastType=type;
        const host=document.getElementById('atResults'); if(!host)return;
        const seq=++requestSeq;
        if(q.length<2){
            host.textContent='Ketik minimal 2 karakter untuk mencari transaksi.';
            const info=document.getElementById('atPageInfo'); if(info)info.textContent='Belum ada hasil';
            const prev=document.getElementById('atPrev'),nxt=document.getElementById('atNext');if(prev)prev.disabled=true;if(nxt)nxt.disabled=true;
            return;
        }
        host.setAttribute('aria-busy','true');
        host.innerHTML='<span class="text-muted"><span class="spinner-border spinner-border-sm me-2"></span>Mencari seluruh histori…</span>';
        try{
            const r=await apiCall('getPagedData',{type,page,pageSize:25,query:q},'000000');
            if(seq!==requestSeq)return;
            const d=r.data||{}; totalPages=d.totalPages||0;
            host.innerHTML=(d.rows||[]).length?`<div class="table-responsive"><table class="table table-sm table-hover align-middle mb-0"><thead><tr><th>Periode</th><th>Tanggal</th><th>ATM</th><th>Resi</th><th>Nominal</th><th>Detail</th></tr></thead><tbody>${d.rows.map(x=>{const row=x.row||[];const ix=type==='SELISIH'?{atm:1,resi:2,nom:3,detail:4}:{atm:2,resi:3,nom:4,detail:5};return `<tr><td>${safe(x.period)}</td><td>${safe(x.date)}</td><td>${safe(row[ix.atm])}</td><td>${safe(row[ix.resi])}</td><td>${safe(fmt(row[ix.nom]))}</td><td>${safe(row[ix.detail])}</td></tr>`}).join('')}</tbody></table></div>`:'<div class="text-muted small py-3">Tidak ada data yang cocok.</div>';
            const info=document.getElementById('atPageInfo');if(info)info.textContent=`${fmt(d.total)} data · halaman ${d.total?d.page:0} dari ${fmt(d.totalPages)}`;
            const prev=document.getElementById('atPrev'),nxt=document.getElementById('atNext');if(prev)prev.disabled=page<=1;if(nxt)nxt.disabled=!d.hasMore;
        }catch(e){if(seq===requestSeq)host.textContent='Pencarian gagal: '+(e.message||'periksa koneksi');}
        finally{if(seq===requestSeq)host.removeAttribute('aria-busy');}
    }
    function init(){refresh();const q=document.getElementById('atQuery');q?.addEventListener('keydown',e=>{if(e.key==='Enter')search(1);});q?.addEventListener('input',()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>{if(q.value.trim().length>=2)search(1);else{requestSeq++;const host=document.getElementById('atResults');if(host)host.textContent='Ketik minimal 2 karakter untuk mencari transaksi.';const info=document.getElementById('atPageInfo');if(info)info.textContent='Belum ada hasil';const p=document.getElementById('atPrev'),n=document.getElementById('atNext');if(p)p.disabled=true;if(n)n.disabled=true;}},350);});document.getElementById('atType')?.addEventListener('change',()=>search(1));}
    return {refresh,search,init};
})();
document.addEventListener('DOMContentLoaded',()=>window.atm129AllTime?.init(),{once:true});
document.addEventListener('DOMContentLoaded',()=>{
    document.querySelectorAll('[data-dashboard-target]').forEach(card=>{
        const go=()=>showPage(card.dataset.dashboardTarget);
        card.addEventListener('click',go);
        card.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();go();}});
    });
},{once:true});

// Penguatan UX global: cegah submit ganda dan berikan fallback error yang konsisten.
window.__atm129Busy = window.__atm129Busy || new Set();
window.atm129RunOnce = async function(key, operation) {
    if (window.__atm129Busy.has(key)) return;
    window.__atm129Busy.add(key);
    try { return await operation(); } finally { window.__atm129Busy.delete(key); }
};


// ==========================================
// 1. STATE MANAGEMENT, THEME & PAGINATION
// ==========================================
let pendingUploadData = [], pendingUploadType = '';
let databaseData = { gl: [], ej: [], selisih: [] }; 
let globalSelisihData = [], globalOpnameData = [], activeResolveRow = null;
let globalConfig = {}; 
let globalHistMap = new Map(), currentDetailData = [], detailType = ''; 

let pageState = { analisaKurang: 1, analisaLebih: 1, analisaSelesai: 1, master: 1, opname: 1, uploadHist: 1, histDetail: 1, arsipPage: 1 };
const PAGE_SIZE = 10;

const ATM129_PERIOD_STORAGE_KEY = 'atm129_active_period_v1';
function getActivePeriod() {
    const input = document.getElementById('globalPeriod');
    let val = input ? input.value : '';
    if (!val) {
        try { val = localStorage.getItem(ATM129_PERIOD_STORAGE_KEY) || ''; } catch (_) {}
    }
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(val)) {
        const d = new Date();
        val = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
    }
    if (input && input.value !== val) input.value = val;
    try { localStorage.setItem(ATM129_PERIOD_STORAGE_KEY, val); } catch (_) {}
    const parts = val.split('-');
    return parts[1] + parts[0];
}
function persistActivePeriod() {
    const input = document.getElementById('globalPeriod');
    if (!input || !/^\d{4}-(0[1-9]|1[0-2])$/.test(input.value)) return;
    try { localStorage.setItem(ATM129_PERIOD_STORAGE_KEY, input.value); } catch (_) {}
    updatePeriodWorkloadStatus();
}

window.superApp = window.superApp || {};

// SAAT USER MENGGANTI BULAN DI NAVBAR
let periodRefreshSequence = 0;
function setPeriodLoading(isLoading, message = '') {
    let notice = document.getElementById('periodSyncStatus');
    if (!notice) {
        notice = document.createElement('div');
        notice.id = 'periodSyncStatus';
        notice.className = 'alert alert-info py-2 px-3 small rounded-3 d-none';
        notice.setAttribute('role', 'status');
        notice.setAttribute('aria-live', 'polite');
        const main = document.querySelector('.main-content');
        if (main) main.prepend(notice);
    }
    notice.textContent = message || (isLoading ? 'Memuat data periode...' : 'Data periode diperbarui.');
    notice.classList.toggle('d-none', !isLoading && !message);
    notice.classList.toggle('alert-danger', !isLoading && !!message);
    notice.classList.toggle('alert-info', isLoading || !message);
}

async function refreshAllPeriodData({showDialog = false} = {}) {
    const sequence = ++periodRefreshSequence;
    const period = getActivePeriod(); // Snapshot agar semua request memakai bulan yang sama.
    const inputPeriod = document.getElementById('globalPeriod');
    if (inputPeriod) inputPeriod.setAttribute('aria-busy', 'true');
    setPeriodLoading(true, `Memuat data periode ${period.substring(0,2)}/${period.substring(2,6)}...`);
    if (showDialog) {
        PlayfulAlert.fire({ title: 'Memuat Periode', text: `Menyinkronkan data ${period.substring(0,2)}/${period.substring(2,6)} di seluruh halaman.`, allowOutsideClick: false, didOpen: () => PlayfulAlert.showLoading() });
    }
    try {
        // Semua data yang mengikuti periode global dimuat pada satu alur.
        await fetchDatabaseData(period);
        if (sequence !== periodRefreshSequence) return; // Abaikan hasil jika pengguna sudah memilih bulan lain.
        await fetchSelisihData(period);
        if (sequence !== periodRefreshSequence) return;

        // Reset filter tanggal yang mungkin tertinggal dari bulan sebelumnya.
        const filterStart = document.getElementById('filterStart');
        if (filterStart && filterStart.value && filterStart.value.substring(0, 7) !== (inputPeriod?.value || '')) filterStart.value = '';
        const filterTglOp = document.getElementById('filterTglOp');
        if (filterTglOp && filterTglOp.value && filterTglOp.value.substring(0, 7) !== (inputPeriod?.value || '')) filterTglOp.value = '';
        const pipelineMonth = document.getElementById('inputBulanPipeline');
        if (pipelineMonth) pipelineMonth.value = inputPeriod?.value || '';

        // Render ulang semua komponen terkait periode setelah state data konsisten.
        renderDataMaster(); renderSelisihTablesFiltered(); renderOpnameTable();
        renderCalendar(); renderDashboard(); updateDataCompletenessBanner(); updatePeriodWorkloadStatus();
        setPeriodLoading(false);
        if (showDialog) PlayfulAlert.close();
    } catch (e) {
        if (sequence !== periodRefreshSequence) return;
        console.error('Gagal memuat periode:', e);
        setPeriodLoading(false, `Gagal memuat periode ${period.substring(0,2)}/${period.substring(2,6)}. Periksa koneksi/API lalu coba lagi.`);
        if (showDialog) PlayfulAlert.fire('Data belum termuat', e.message || 'Gagal memuat data periode.', 'error');
        throw e;
    } finally {
        if (sequence === periodRefreshSequence && inputPeriod) inputPeriod.removeAttribute('aria-busy');
    }
}

superApp.changePeriod = async function() {
    persistActivePeriod();
    try { await refreshAllPeriodData({showDialog: true}); }
    catch (e) { /* Pesan sudah ditampilkan di status dan dialog. */ }
};
superApp.shiftPeriod = function(direction) {
    const input = document.getElementById('globalPeriod');
    if (!input) return;
    const current = input.value || (() => { getActivePeriod(); return input.value; })();
    const parts = current.split('-').map(Number);
    const next = new Date(parts[0], parts[1] - 1 + Number(direction || 0), 1);
    input.value = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`;
    input.dispatchEvent(new Event('change', { bubbles: true }));
};
superApp.goToCurrentPeriod = function() {
    const input = document.getElementById('globalPeriod');
    if (!input) return;
    const now = new Date();
    const value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    if (input.value === value) { refreshAllPeriodData({showDialog: false}).catch(() => {}); return; }
    input.value = value;
    input.dispatchEvent(new Event('change', { bubbles: true }));
};
superApp.openPendingWork = function() {
    const verify = (databaseData.ej || []).some(row => String(row[5] || '').toUpperCase().includes('PERLU VERIFIKASI'));
    const pending = (globalSelisihData || []).some(row => String(row[5] || '').toLowerCase() === 'belum');
    if (verify) showPage('pusatdata');
    else if (pending) showPage('analisa');
    else showPage('dashboard');
};

function updatePeriodWorkloadStatus() {
    const badge = document.getElementById('periodWorkloadBadge');
    const text = document.getElementById('periodWorkloadText');
    if (!badge || !text) return;
    const verifyCount = (databaseData.ej || []).filter(row => String(row[5] || '').toUpperCase().includes('PERLU VERIFIKASI')).length;
    const pendingCount = (globalSelisihData || []).filter(row => String(row[5] || '').toLowerCase() === 'belum').length;
    const total = verifyCount + pendingCount;
    badge.classList.toggle('is-pending', total > 0);
    badge.classList.toggle('is-clear', total === 0);
    badge.setAttribute('aria-label', `${verifyCount} perlu verifikasi, ${pendingCount} selisih belum selesai`);
    text.textContent = total > 0 ? `${verifyCount} verifikasi · ${pendingCount} selisih` : 'Tidak ada kasus tertunda';
}

function changePage(section, newPage) {
    pageState[section] = newPage;
    if(section.includes('analisa')) renderSelisihTablesFiltered();
    else if(section === 'master') renderDataMaster();
    else if(section === 'opname') renderOpnameTable();
    else if(section === 'uploadHist') renderUploadHistory();
    else if(section === 'histDetail') renderHistoryDetailTable();
}

const formatRp = (angka) => (angka ? new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR' }).format(angka) : "Rp 0");
const formatNum = (angka) => (angka ? new Intl.NumberFormat('id-ID').format(angka) : "0");

const PlayfulAlert = Swal.mixin({ customClass: { popup: 'rounded-5 shadow-lg border-0', confirmButton: 'btn btn-primary rounded-pill px-4 fw-bold shadow-sm mx-1 bouncy-hover', cancelButton: 'btn btn-light rounded-pill px-4 fw-bold shadow-sm mx-1 bouncy-hover' }, buttonsStyling: false });

document.addEventListener("DOMContentLoaded", () => {
    getActivePeriod();
    fetchConfig();
    refreshAllPeriodData().catch(() => {});
    const settingModal = document.getElementById('modal-system-settings');
    if(settingModal) settingModal.addEventListener('show.bs.modal', renderTellerConfig);
});

async function fetchConfig() {
    try {
        const result = await apiCall('getConfig');
        if(result && result.success) {
            globalConfig = result.data; 
            document.getElementById('cfgCabang').value = globalConfig.cfgCabang || 'Kantor Cabang Pembantu Babulu';
            document.getElementById('cfgAlamat').value = globalConfig.cfgAlamat || 'Jl. Propinsi KM. 48 RT. 05 RW. 02';
            document.getElementById('cfgPimpinan').value = globalConfig.cfgPimpinan || 'ENDY PRATAMA';
            document.getElementById('cfgAdmin').value = globalConfig.cfgAdmin || 'SUCI AINUL FITRI';
            document.getElementById('cfgSecurity').value = globalConfig.cfgSecurity || 'DADAN'; 
            
            if(document.getElementById('cfgRekDebet')) {
                document.getElementById('cfgRekDebet').value = globalConfig.cfgRekDebet || '1299000105';
            }
            if(document.getElementById('cfgNamaDebet')) {
                document.getElementById('cfgNamaDebet').value = globalConfig.cfgNamaDebet || 'KWJBN SGR-ATM DLM PENYELESAIAN';
            }
            
            // Terapkan Logo Jika Ada
            if(globalConfig.cfgLogoKiri) {
                document.getElementById('previewLogoKiri').src = globalConfig.cfgLogoKiri;
                document.getElementById('previewLogoKiri').style.display = 'block';
                document.getElementById('textLogoKiri').style.display = 'none';
                document.getElementById('cetakKop_logoKiri1').src = globalConfig.cfgLogoKiri;
                document.getElementById('cetakKop_logoKiri1').style.display = 'inline-block';
                document.getElementById('cetakKop_logoKiri2').src = globalConfig.cfgLogoKiri;
                document.getElementById('cetakKop_logoKiri2').style.display = 'inline-block';
                const lk3 = document.getElementById('cetakKop_logoKiri3');
                if (lk3) { lk3.src = globalConfig.cfgLogoKiri; lk3.style.display = 'inline-block'; }
            }
            if(globalConfig.cfgLogoKanan) {
                document.getElementById('previewLogoKanan').src = globalConfig.cfgLogoKanan;
                document.getElementById('previewLogoKanan').style.display = 'block';
                document.getElementById('textLogoKanan').style.display = 'none';
                document.getElementById('cetakKop_logoKanan1').src = globalConfig.cfgLogoKanan;
                document.getElementById('cetakKop_logoKanan1').style.display = 'inline-block';
                document.getElementById('cetakKop_logoKanan2').src = globalConfig.cfgLogoKanan;
                document.getElementById('cetakKop_logoKanan2').style.display = 'inline-block';
                const rk3 = document.getElementById('cetakKop_logoKanan3');
                if (rk3) { rk3.src = globalConfig.cfgLogoKanan; rk3.style.display = 'inline-block'; }
            }
        }
    } catch (e) { console.error("Gagal memuat konfigurasi cloud", e); }
}

// ==========================================
// UTILITAS FILE READER & FAKE PROGRESS BAR
// ==========================================
function readFileAsText(file) {
    return new Promise((resolve, reject) => {
        let reader = new FileReader();
        reader.onload = e => resolve(e.target.result);
        reader.onerror = e => reject(e);
        reader.readAsText(file);
    });
}

let progressInterval;
function showProgressAlert(title, text) {
    Swal.fire({
        title: `<h5 class="fw-black mb-0">${title}</h5>`,
        html: `<p class="small text-muted mb-3">${text}</p>
               <div class="progress progress-swal"><div id="swalProgressBar" class="progress-bar progress-bar-striped progress-bar-animated bg-primary" style="width: 0%">0%</div></div>`,
        allowOutsideClick: false, showConfirmButton: false, buttonsStyling: false
    });
}

function updateProgress(percent) {
    const pb = document.getElementById('swalProgressBar');
    if(pb) { pb.style.width = Math.round(percent) + '%'; pb.innerText = Math.round(percent) + '%'; }
}

function startFakeProgress(maxPercent = 90) {
    let p = 0;
    progressInterval = setInterval(() => {
        p += Math.random() * 5; // Naik acak
        if (p > maxPercent) p = maxPercent;
        updateProgress(p);
    }, 400);
}

function stopFakeProgress() {
    clearInterval(progressInterval);
    updateProgress(100);
    setTimeout(() => { Swal.close(); }, 600); // Tutup otomatis saat 100%
}

// Inisialisasi Efek Visual Drag & Drop
document.addEventListener("DOMContentLoaded", () => {
    ['dzGL', 'dzEJ'].forEach(id => {
        const zone = document.getElementById(id);
        const input = zone ? zone.querySelector('input[type="file"]') : null;
        const badge = zone ? zone.querySelector('.file-count-badge') : null;
        if(!zone || !input) return;

        zone.addEventListener('dragover', e => { e.preventDefault(); zone.classList.add('dragover'); });
        zone.addEventListener('dragleave', e => { e.preventDefault(); zone.classList.remove('dragover'); });
        zone.addEventListener('drop', e => {
            e.preventDefault(); zone.classList.remove('dragover');
            if (e.dataTransfer.files.length) {
                input.files = e.dataTransfer.files;
                if(badge) { badge.innerText = `${input.files.length} File`; badge.classList.remove('d-none'); }
            }
        });
        input.addEventListener('change', () => {
            if(input.files.length && badge) { badge.innerText = `${input.files.length} File`; badge.classList.remove('d-none'); }
        });
    });
});

function renderTellerConfig() {
    const container = document.getElementById('tellerConfigContainer');
    if(!container) return;
    let atms = new Set();
    (databaseData.ej || []).forEach(r => { if(r[2]) atms.add(String(r[2]).trim().toUpperCase()); });
    (databaseData.gl || []).forEach(r => { if(r[2]) atms.add(String(r[2]).trim().toUpperCase()); });
    let atmArray = Array.from(atms).filter(a => a !== 'ATM' && a !== 'ID MESIN' && a !== '');
    if(atmArray.length === 0) atmArray = ['KTM12901'];
    
    let html = '<label class="small fw-bold text-muted mb-2"><i class="bi bi-people-fill text-primary"></i> Penanggung Jawab (Teller) per Mesin ATM</label><div class="row g-2">';
    atmArray.forEach(atm => {
        let savedTeller = globalConfig['cfgTeller_' + atm] || '';
        html += `<div class="col-md-6"><div class="input-group input-group-sm shadow-sm rounded-pill overflow-hidden"><span class="input-group-text bg-primary text-white fw-bold border-0" style="width: 90px; justify-content: center;">${atm}</span><input type="text" class="form-control cfg-teller-input border-0 bg-light fw-bold" data-atm="${atm}" value="${savedTeller}" placeholder="Nama Teller"></div></div>`;
    });
    container.innerHTML = html + '</div>';
}

// Fungsi mengecilkan gambar agar tidak memberatkan Database (Max 300px)
function compressImageToBase64(file) {
    return new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = (e) => {
            const img = new Image();
            img.onload = () => {
                const canvas = document.createElement('canvas');
                const MAX_WIDTH = 300; 
                let width = img.width; let height = img.height;
                if (width > MAX_WIDTH) { height = Math.round((height * MAX_WIDTH) / width); width = MAX_WIDTH; }
                canvas.width = width; canvas.height = height;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, width, height);
                resolve(canvas.toDataURL('image/png', 0.8));
            };
            img.src = e.target.result;
        };
        reader.readAsDataURL(file);
    });
}

superApp.saveBAConfig = async function() {
    let payload = { 
        cfgCabang: document.getElementById('cfgCabang').value, 
        cfgAlamat: document.getElementById('cfgAlamat').value, 
        cfgPimpinan: document.getElementById('cfgPimpinan').value, 
        cfgAdmin: document.getElementById('cfgAdmin').value,
        cfgSecurity: document.getElementById('cfgSecurity').value,
        
        // [PERBAIKAN]: Menarik data dari dua input baru
        cfgRekDebet: document.getElementById('cfgRekDebet') ? document.getElementById('cfgRekDebet').value : '',
        cfgNamaDebet: document.getElementById('cfgNamaDebet') ? document.getElementById('cfgNamaDebet').value : '',
        
        cfgLogoKiri: globalConfig.cfgLogoKiri || '',
        cfgLogoKanan: globalConfig.cfgLogoKanan || ''
    };
    
    
    document.querySelectorAll('.cfg-teller-input').forEach(input => { payload['cfgTeller_' + input.getAttribute('data-atm')] = input.value.toUpperCase(); });
    
    PlayfulAlert.fire({ title: 'Menyimpan & Memproses Gambar...', allowOutsideClick: false }); PlayfulAlert.showLoading();
    
    try {
        // Proses Logo Kiri
        const fileKiri = document.getElementById('uploadLogoKiri').files[0];
        if(fileKiri) payload.cfgLogoKiri = await compressImageToBase64(fileKiri);
        // Proses Logo Kanan
        const fileKanan = document.getElementById('uploadLogoKanan').files[0];
        if(fileKanan) payload.cfgLogoKanan = await compressImageToBase64(fileKanan);

        const result = await apiCall('saveConfig', payload);
        if(result && result.success) {
            globalConfig = payload; 
            fetchConfig(); // Reload view
            PlayfulAlert.fire('Berhasil!', 'Konfigurasi Surat & Logo berhasil disimpan ke Database Cloud.', 'success');
        } else PlayfulAlert.fire('Gagal', result.message, 'error');
    } catch (err) { PlayfulAlert.fire('Error', err.toString(), 'error'); }
};

// ==========================================
// SMART ROUTER (PENCEGAH LAYAR BLANK PUTIH)
// ==========================================
function showPage(pageId) {
    // 1. Pemetaan Otomatis (Legacy Mapping) untuk ID yang sudah digabung
    const legacyMap = {
        'kalender': 'dashboard',
        'datamaster': 'pusatdata',
        'upload': 'pusatdata'
    };
    
    // Tentukan ID target (Gunakan pemetaan baru jika itu adalah ID lama)
    let targetId = legacyMap[pageId] || pageId;
    let targetSection = document.getElementById(targetId);
    
    // 2. Safety Net: Jika halaman tidak ada, hentikan fungsi agar tidak Blank Putih
    if (!targetSection) {
        console.warn("Smart Router: Mengabaikan navigasi karena ID tidak ditemukan ->", targetId);
        return; 
    }

    // 3. Sembunyikan semua section utama (Sapu bersih layar)
    document.querySelectorAll('.page-section').forEach(el => {
        el.classList.add('d-none');
        el.classList.remove('fade-in');
    });

    // 4. Munculkan section yang dituju
    targetSection.classList.remove('d-none');
    
    // Beri sedikit delay untuk memicu animasi masuk (fade-in) yang mulus
    setTimeout(() => {
        targetSection.classList.add('fade-in');
    }, 10);

    // 5. Auto-Klik Tab yang Sesuai (Keajaiban Transisi)
    // Jika sistem mendeteksi panggilan ke ID lama, router akan memindahkannya ke Tab yang tepat
    if (pageId === 'kalender') {
        let tab = document.getElementById('tab-dash-calendar');
        if (tab) tab.click();
    } 
    else if (pageId === 'datamaster') {
        let tab = document.getElementById('tab-data-master');
        if (tab) tab.click();
    } 
    else if (pageId === 'upload') {
        let tab = document.getElementById('tab-data-upload');
        if (tab) tab.click();
    }

    // 5b. Sinkronisasi status aktif pada Sidebar Desktop & Bottom Nav Mobile
    document.querySelectorAll('.sidebar .nav-link[data-nav-page]').forEach(link => {
        const isActive = link.getAttribute('data-nav-page') === targetId;
        link.classList.toggle('active', isActive);
        link.classList.toggle('text-secondary', !isActive);
    });
    document.querySelectorAll('.floating-bottom-nav .nav-item[data-nav-page]').forEach(link => {
        const isActive = link.getAttribute('data-nav-page') === targetId;
        link.classList.toggle('active-bottom', isActive);
        link.classList.toggle('text-secondary', !isActive);
        const ic = link.querySelector('i');
        if (ic) ic.classList.toggle('text-primary', isActive);
    });

    // 5c. Sinkronisasi URL Hash agar tombol Back/Forward browser berfungsi
    if (!window.__atm129SkipHashSync) {
        const nextHash = '#' + targetId;
        if (window.location.hash !== nextHash) {
            try { history.pushState({ page: targetId }, '', nextHash); } catch (_) { window.location.hash = nextHash; }
        }
    }

    // 6. Gulir layar kembali ke atas dengan halus
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

document.getElementById('themeToggle').addEventListener('click', () => {
    const html = document.documentElement;
    const next = html.getAttribute('data-bs-theme') === 'dark' ? 'light' : 'dark';
    html.setAttribute('data-bs-theme', next);
    try { localStorage.setItem('atm129_theme', next); } catch (_) {}
    const icon = document.querySelector('#themeToggle i');
    if (icon) icon.className = next === 'dark' ? 'bi bi-sun-fill' : 'bi bi-moon-stars-fill';
    uxToast(next === 'dark' ? 'Tema gelap diaktifkan.' : 'Tema terang diaktifkan.', 'success', 1800);
});

function renderPagination(totalItems, currentPage, pageSize, callbackSection) {
    const totalPages = Math.ceil(totalItems / pageSize) || 1;
    if (totalItems === 0) return '';
    let html = `<div class="d-flex justify-content-between align-items-center mt-2 px-3 py-2 bg-light rounded-bottom-4 border-top"><small class="text-muted fw-bold" style="font-size:0.7rem">Menampilkan ${(currentPage-1)*pageSize + 1} - ${Math.min(currentPage*pageSize, totalItems)} dari ${totalItems} baris</small><nav><ul class="pagination pagination-sm mb-0 shadow-sm">`;
    html += `<li class="page-item ${currentPage === 1 ? 'disabled' : ''}"><a class="page-link rounded-start-pill fw-bold" href="#" onclick="changePage('${callbackSection}', ${currentPage - 1})">Prev</a></li>`;
    let startPage = Math.max(1, currentPage - 1); let endPage = Math.min(totalPages, currentPage + 1);
    if(startPage > 1) html += `<li class="page-item disabled"><a class="page-link" href="#">...</a></li>`;
    for(let i=startPage; i<=endPage; i++){ html += `<li class="page-item ${i === currentPage ? 'active' : ''}"><a class="page-link fw-bold" href="#" onclick="changePage('${callbackSection}', ${i})">${i}</a></li>`; }
    if(endPage < totalPages) html += `<li class="page-item disabled"><a class="page-link" href="#">...</a></li>`;
    html += `<li class="page-item ${currentPage === totalPages ? 'disabled' : ''}"><a class="page-link rounded-end-pill fw-bold" href="#" onclick="changePage('${callbackSection}', ${currentPage + 1})">Next</a></li></ul></nav></div>`;
    return html;
}

function populateDatalist(listId, dataSet) {
    const dl = document.getElementById(listId); if (!dl) return;
    dl.innerHTML = Array.from(dataSet).filter(Boolean).map(val => `<option value="${val}">`).join('');
}

// ==========================================
// 2. PARSER DATA (MULTI-FILE) & PREVIEW UPLOAD
// ==========================================
async function processGL() {
    const fileInput = document.getElementById('glFile');
    const files = fileInput.files;
    if (!files.length) return PlayfulAlert.fire('Error', 'Silakan pilih/tarik file GL terlebih dahulu!', 'error');

    let glData = [];
    showProgressAlert('Membaca File GL...', 'Sedang mengekstrak ribuan baris data...');
    let processedFiles = 0;

    for (let file of files) {
        let text = await readFileAsText(file);
        
        // [ANTI-ERROR] VALIDASI FILE TERTUKAR
        if (text.includes("TRANSACTION START") || text.includes("PIN ENTERED") || text.includes("CASH TAKEN")) {
            Swal.close();
            return PlayfulAlert.fire('File Tertukar!', `File <b>${file.name}</b> sepertinya adalah file Jurnal Mesin (EJ). Anda menaruhnya di kolom GL.`, 'error');
        }

        const lines = text.split('\n');
        const regex = /^\s*(\d{1,2}[-/]\d{1,2}[-/]\d{4})\s+.*?\s+(\w*(?:\d{4})KTM\d+)\s+([\d,]+(?:\.\d+)?)/;
        lines.forEach(line => {
            const match = line.match(regex);
            if (match) {
                const noResi = parseInt(match[2].split('KTM')[0], 10).toString(); 
                const nominal = parseFloat(match[3].replace(/,/g, ''));
                const atm = "KTM" + match[2].split('KTM')[1]; 
                const tglSplit = match[1].split(/[-/]/);
                const formatTgl = `${tglSplit[2]}-${tglSplit[1].padStart(2, '0')}-${tglSplit[0].padStart(2, '0')}`;
                glData.push([formatTgl, atm, noResi, nominal, 'TARIK TUNAI', match[2]]);
            }
        });
        processedFiles++;
        updateProgress((processedFiles / files.length) * 100);
    }
    
    setTimeout(() => {
        Swal.close();
        if(glData.length === 0) return PlayfulAlert.fire('Data Kosong', 'Tidak ada data GL yang valid pada file ini.', 'warning');
        showPreviewModal(glData, 'GL');
    }, 500);
}

async function processEJ() {
    const fileInput = document.getElementById('ejFile');
    const files = fileInput.files;
    if (!files.length) return PlayfulAlert.fire('Error', 'Silakan pilih/tarik file EJ terlebih dahulu!', 'error');

    let ejData = [];
    showProgressAlert('Membaca File EJ...', 'Sedang merakit jurnal mesin...');
    let processedFiles = 0;

    const atmIdMap = {
        "346": "KTM12902",
        "075": "KTM12901",
        "75": "KTM12901"
    };

    for (let file of files) {
        let text = await readFileAsText(file);
        
        if (!text.includes("TRANSACTION START") && !text.includes("PIN ENTERED") && !text.includes("EMV AID")) {
            Swal.close();
            return PlayfulAlert.fire('File Tertukar!', `File <b>${file.name}</b> sepertinya BUKAN file Jurnal Mesin. Pastikan ini bukan file GL.`, 'error');
        }

        const lines = text.split('\n');
        let currentTx = {}; let isLookingForJumlah = false; let lastValidAtmId = 'UNKNOWN'; let lastValidDate = '';
        
        // 🚀 [PERBAIKAN 1]: Tracker untuk menebak Resi yang hilang (Khusus Transaksi Gagal)
        let lastValidResi = 0; 
        
        function saveCurrentTransaction() {
            // 🚀 [PERBAIKAN 2]: Jika transaksi GAGAL dan Resi tidak tercetak, kita TEBAK urutan Resinya!
            if (!currentTx.noResi && currentTx.status && currentTx.status.includes("GAGAL")) {
                if (lastValidResi > 0) {
                    lastValidResi++; // Lanjutkan urutan resi sebelumnya (Misal: 8491 menjadi 8492)
                    currentTx.noResi = lastValidResi.toString();
                } else {
                    currentTx.noResi = "GAGAL_TANPA_RESI";
                }
            }

            if (currentTx.noResi) {
                if (!currentTx.tanggal) currentTx.tanggal = lastValidDate;
                
                // 🚀 PERBAIKAN LOGIKA STATUS 
                if (currentTx.cashTaken) {
                    currentTx.status = "SUKSES";
                } else if (!currentTx.status) {
                    // Jika Tarik Tunai tapi TIDAK ADA Cash Taken, itu PASTI GAGAL (Apapun nominalnya)
                    if (currentTx.jenis === "TARIK TUNAI" || currentTx.jenis === "PENARIKAN TUNAI TANPA KARTU") {
                        currentTx.status = "GAGAL - UANG TIDAK KELUAR";
                    } 
                    else if (currentTx.nominal > 0) {
                        if (currentTx.jenis === "TRANSFER") currentTx.status = "SUKSES (TRANSFER)";
                        else if (currentTx.jenis === "PEMBAYARAN") currentTx.status = "SUKSES (PEMBELIAN/PAYMENT)";
                        else currentTx.status = "SUKSES";
                    } else {
                        // Jangan menyimpulkan NON-FINANSIAL hanya karena nominal tidak ditemukan.
                        // Log dapat terpotong atau sesi dapat berulang setelah gangguan komunikasi.
                        currentTx.status = currentTx.jenis === "NON-FINANSIAL"
                            ? "NON-FINANSIAL"
                            : "PERLU VERIFIKASI - JENIS/NOMINAL TIDAK TERKONFIRMASI";
                    }
                }
                if (!currentTx.nominal) currentTx.nominal = 0;
                
                let finalAtmId = currentTx.atm; 
                if (!finalAtmId || finalAtmId === 'UNKNOWN') finalAtmId = lastValidAtmId;
                
                ejData.push([currentTx.tanggal, finalAtmId, currentTx.noResi, currentTx.nominal, currentTx.status]);
            }
            currentTx = {}; isLookingForJumlah = false;
        }

        for (let i = 0; i < lines.length; i++) {
            let line = lines[i].trim();
            
            // 🚀 [PERBAIKAN 3]: Picu penyimpanan JIKA ada indikator akhir transaksi DAN (punya resi ATAU statusnya gagal)
            if (line.includes("<- TRANSACTION END") || line.includes("-> TRANSACTION START") || line.includes("EMV AID ") || line.includes("PIN ENTERED") || line.includes("TRACK 2 DATA")) { 
                if (currentTx.noResi || (currentTx.status && currentTx.status.includes("GAGAL"))) {
                    saveCurrentTransaction(); 
                }
            }
            
            if (line.includes("CASH TAKEN")) currentTx.cashTaken = true;
            
            const dateMatch = line.match(/^(\d{2})\/(\d{2})\/(\d{2})\s+(\d{2}:\d{2}:\d{2})\s+([A-Z0-9]+)/);
            if (dateMatch) { 
                currentTx.tanggal = `20${dateMatch[3]}-${dateMatch[2]}-${dateMatch[1]}`; 
                lastValidDate = currentTx.tanggal; 
                
                let tempAtm = dateMatch[5].trim(); 
                if (atmIdMap[tempAtm]) tempAtm = atmIdMap[tempAtm];
                
                if (/[A-Z]/i.test(tempAtm) || tempAtm.length >= 2) {
                    lastValidAtmId = tempAtm; 
                }
                currentTx.atm = lastValidAtmId; 
            }
            
            const resiMatch = line.match(/(?:NO\s+RESI|NO\s+REF\.?|REFF\s+NO)\s*:?\s*(\d+)/i);
            if (resiMatch) {
                currentTx.noResi = parseInt(resiMatch[1], 10).toString();
                lastValidResi = parseInt(currentTx.noResi, 10); // Simpan resi sah terakhir
            }
            
            const smartEmvMatch = line.match(/SMART EMV\s+(\d+)/);
            if (smartEmvMatch) {
                currentTx.noResi = parseInt(smartEmvMatch[1], 10).toString();
                lastValidResi = parseInt(currentTx.noResi, 10);
            }
            
            let textUpper = line.toUpperCase();
            if (textUpper.includes("PENARIKAN TUNAI") || textUpper.includes("TARIK TUNAI") || textUpper.includes("WITHDRAWAL")) currentTx.jenis = "TARIK TUNAI";
            else if (textUpper.includes("TRANSFER") || textUpper.includes("PEMINDAH BUKUAN") || textUpper.includes("KE BANK") || textUpper.includes("REK TUJUAN")) currentTx.jenis = "TRANSFER";
            else if (textUpper.includes("PEMBELIAN") || textUpper.includes("PEMBAYARAN") || textUpper.includes("VOUCHER") || textUpper.includes("PAYMENT") || textUpper.includes("TOKEN")) currentTx.jenis = "PEMBAYARAN";
            else if (textUpper.includes("INFORMASI SALDO") || textUpper.includes("UBAH/GANTI PIN") || textUpper.includes("PIN CHANGE") || textUpper.includes("PIN SUCCESSFULLY") || textUpper.includes("FORCE CHANGE PIN")) { currentTx.jenis = "NON-FINANSIAL"; currentTx.status = "NON-FINANSIAL"; }
            
            // 🚀 [PERBAIKAN 4]: Tangkap Nominal dari tombol yang diketik Nasabah untuk transaksi yang gagal!
            const amountEnteredMatch = textUpper.match(/AMOUNT\s+(\d+)\s+ENTERED/);
            if (amountEnteredMatch && !currentTx.nominal) {
                // Menghilangkan 2 digit sen di belakang (Misal: 250000000 -> 2500000)
                currentTx.nominal = parseFloat(amountEnteredMatch[1]) / 100; 
            }

            if ((textUpper.includes("JUMLAH") || textUpper.includes("AMOUNT") || textUpper.includes("TOTAL")) && !textUpper.includes("ENTERED") && !textUpper.includes("SALDO")) {
                isLookingForJumlah = true; const inlineJumlah = line.match(/(?:RP\.?|:|\.)\s*([\d,]+(?:\.\d+)?)/i);
                if (inlineJumlah) { currentTx.nominal = parseFloat(inlineJumlah[1].replace(/,/g, '')); isLookingForJumlah = false; }
            } else if (isLookingForJumlah) {
                if (!line.match(/^\d{2}:\d{2}:\d{2}/)) { const nextLineJumlah = line.match(/^([\d,]+(?:\.\d+)?)/); if (nextLineJumlah) currentTx.nominal = parseFloat(nextLineJumlah[1].replace(/,/g, '')); }
                isLookingForJumlah = false; 
            }
            
            if (textUpper.includes("TRANSAKSI SUKSES") || (textUpper.includes("SUCCESSFUL") && !textUpper.includes("PIN"))) {
                currentTx.status = (currentTx.jenis === "TRANSFER") ? "SUKSES (TRANSFER)" : (currentTx.jenis === "PEMBAYARAN") ? "SUKSES (PEMBELIAN/PAYMENT)" : "SUKSES";
            }
            
            const communicationIssues = ["COMMUNICATION ERROR", "COMMUNICATION OFFLINE"];
            if (communicationIssues.some(err => textUpper.includes(err)) && !currentTx.cashTaken) {
                // Gangguan komunikasi tidak membuktikan transaksi gagal debit; perlu rekonsiliasi host/GL.
                currentTx.status = "PERLU VERIFIKASI - GANGGUAN KOMUNIKASI";
            }
            const errorKeywords = ["SALDO KURANG", "SALAH MASUKKAN PIN", "KARTU ANDA SUDAH KADALUARSA", "HIGH BILL MIX ERROR", "ANDA MELEBIHI BATAS LIMIT", "DO NOT HONOR","LOW BILL MIX ERROR", "DISPENSER ERROR", "CDM ERROR", "KD.ARE/NO.TELP TDK TERDAFTA", "RESTRICTED PHONE NUMBER", "MELEBIHI LIMIT", "INACTIVE ACCOUNT", "UNABLE TO PROCESS", "TIDAK DAPAT DIPROSES", "INVALID ZERO AMOUNT", "INVALID INSTITUTION", "RESPONSE CODE GAGAL", "CHIP CARD SECURITY FAILURE", "PROCESSOR TEMP DOWN", "KARTU ANDA TERDAFTAR SBG", "TRANSAKSI SEDANG DIPROSES", "NO ARPC", "SUSPECT"];
            errorKeywords.forEach(err => { if (textUpper.includes(err) && !currentTx.cashTaken) currentTx.status = "GAGAL - " + err; });
            if (line.match(/TRANSACTION \d+ FAILED/i) && !currentTx.cashTaken) currentTx.status = "GAGAL - TRANSACTION FAILED";
        }
        
        // Pastikan sisa transaksi di baris paling bawah tetap tersimpan
        if (currentTx.noResi || (currentTx.status && currentTx.status.includes("GAGAL"))) {
            saveCurrentTransaction();
        }
        
        processedFiles++;
        updateProgress((processedFiles / files.length) * 100);
    }
    
    // Deduplikasi sesi yang mengeluarkan nomor resi sama (contoh SMART EMV 5669 muncul ulang).
    // Pertahankan status dengan bukti terkuat; jangan biarkan sesi kosong belakangan menimpa gangguan komunikasi.
    const ejStatusRank = status => {
        const v = String(status || '').toUpperCase();
        if (v.includes('CASH TAKEN') || v.includes('SUKSES')) return 5;
        if (v.includes('PERLU VERIFIKASI') || v.includes('COMMUNICATION')) return 4;
        if (v.includes('GAGAL')) return 3;
        if (v.includes('NON-FINANSIAL')) return 2;
        return 1;
    };
    const deduped = new Map();
    ejData.forEach(row => {
        const key = [String(row[0] || '').slice(0,10), String(row[1] || '').trim(), String(row[2] || '').trim()].join('|');
        if (!deduped.has(key)) { deduped.set(key, row); return; }
        const old = deduped.get(key);
        const oldRank = ejStatusRank(old[4]), newRank = ejStatusRank(row[4]);
        const chosen = newRank > oldRank ? row.slice() : old.slice();
        chosen[3] = Math.max(Number(old[3]) || 0, Number(row[3]) || 0);
        // Kalau sesi mana pun menunjukkan gangguan komunikasi, jangan klasifikasikan sebagai non-finansial.
        const statuses = [String(old[4] || ''), String(row[4] || '')];
        if (statuses.some(v => /COMMUNICATION ERROR|COMMUNICATION OFFLINE|GANGGUAN KOMUNIKASI/i.test(v)) && !statuses.some(v => /SUKSES/i.test(v))) {
            chosen[4] = 'PERLU VERIFIKASI - GANGGUAN KOMUNIKASI';
        }
        deduped.set(key, chosen);
    });
    ejData = Array.from(deduped.values());

    setTimeout(() => {
        Swal.close();
        if (ejData.length === 0) return PlayfulAlert.fire('Data Kosong', 'Tidak ditemukan transaksi pada file EJ ini.', 'warning');
        showPreviewModal(ejData, 'EJ');
    }, 500);
}


function showPreviewModal(data, type) {
    pendingUploadData = data; pendingUploadType = type === 'GL' ? 'uploadGL' : 'uploadEJ';
    document.getElementById('previewType').innerText = type; document.getElementById('previewCount').innerText = data.length.toLocaleString('id-ID');
    const thead = document.getElementById('previewTableHeader'); const tbody = document.getElementById('previewTableBody');
    thead.innerHTML = type === 'GL' ? `<tr><th>Tanggal</th><th>ATM</th><th>Resi</th><th>Nominal</th><th>Jenis</th><th>Referensi</th></tr>` : `<tr><th>Tanggal</th><th>ATM</th><th>Resi</th><th>Nominal</th><th>Status Transaksi</th></tr>`;
    const rowsHtml = data.slice(0, 100).map(row => {
        if (type === 'GL') return `<tr><td class="text-secondary fw-medium">${row[0]}</td><td><span class="badge bg-secondary rounded-pill">${row[1]}</span></td><td class="fw-bold">${row[2]}</td><td class="text-primary fw-bold">${formatRp(row[3])}</td><td><span class="badge bg-info text-dark rounded-pill">${row[4]}</span></td><td class="text-muted"><small>${row[5]}</small></td></tr>`;
        let badge = row[4].includes('SUKSES') ? `bg-success-subtle text-success` : row[4].includes('GAGAL') ? `bg-danger-subtle text-danger` : row[4].includes('PERLU VERIFIKASI') ? `bg-warning-subtle text-dark` : `bg-light text-secondary`;
        return `<tr><td class="text-secondary fw-medium">${row[0]}</td><td><span class="badge bg-secondary rounded-pill">${row[1]}</span></td><td class="fw-bold">${row[2]}</td><td class="text-primary fw-bold">${formatRp(row[3])}</td><td><span class="badge rounded-pill px-3 py-1 ${badge}">${row[4]}</span></td></tr>`;
    }).join('');
    let extraMsg = data.length > 100 ? `<tr><td colspan="6" class="text-center text-muted fst-italic py-3 bg-light">Menampilkan 100 baris pertama dari ${data.length.toLocaleString('id-ID')} baris...</td></tr>` : '';
    tbody.innerHTML = rowsHtml + extraMsg;
    new bootstrap.Modal(document.getElementById('previewModal')).show();
}

document.getElementById('btnConfirmUpload').addEventListener('click', () => {
    const m = bootstrap.Modal.getInstance(document.getElementById('previewModal')); if(m) m.hide();
    sendToBackend(pendingUploadType, pendingUploadData);
});

async function sendToBackend(action, data) {
    showProgressAlert('Menyinkronkan ke Cloud...', 'Sedang mendistribusikan puluhan ribu data ke database bulanan...');
    startFakeProgress(95); // Simulasikan loading naik pelan-pelan sampai 95%
    
    try {
        const result = await apiCall(action, data);
        stopFakeProgress(); // Paksa loading jadi 100% karena data berhasil diterima
        
        setTimeout(() => {
            if(result && result.success) {
                PlayfulAlert.fire('Berhasil!', `Data sukses disimpan. Dimasukkan: <b>${result.data.added}</b> baris baru.`, 'success');
                uxToast(`Upload selesai (${result.data.added} baris baru). Siap analisa?`, 'success', 8000, {
                    label: 'Jalankan Analisa',
                    onClick: () => { showPage('analisa'); setTimeout(() => triggerAnalysis(), 250); }
                });
                // Hapus badge dan input
                document.querySelectorAll('.file-count-badge').forEach(el => el.classList.add('d-none'));
                document.getElementById('glFile').value = ""; document.getElementById('ejFile').value = "";
                fetchDatabaseData(); 
            } else PlayfulAlert.fire('Error Backend', result ? result.message : 'Koneksi terputus', 'error');
        }, 500);
    } catch (err) { 
        Swal.close();
        PlayfulAlert.fire('Error', err.toString(), 'error'); 
    }
}


function renderUploadHistory() {
    if(!databaseData.gl && !databaseData.ej) return;
    globalHistMap.clear();
    (databaseData.gl || []).forEach(r => { let tgl = String(r[1]).substring(0,10); if(!tgl || tgl === 'undefined') return; let key = `GL_${tgl}`; if(!globalHistMap.has(key)) globalHistMap.set(key, {date: tgl, type: 'GL', data: []}); globalHistMap.get(key).data.push(r); });
    (databaseData.ej || []).forEach(r => { let tgl = String(r[1]).substring(0,10); if(!tgl || tgl === 'undefined') return; let key = `EJ_${tgl}`; if(!globalHistMap.has(key)) globalHistMap.set(key, {date: tgl, type: 'EJ', data: []}); globalHistMap.get(key).data.push(r); });

    let histArr = Array.from(globalHistMap.values()).sort((a,b) => new Date(b.date) - new Date(a.date));
    const fTerm = document.getElementById('filterUploadHist').value.toLowerCase();
    if(fTerm) histArr = histArr.filter(h => h.date.toLowerCase().includes(fTerm) || h.type.toLowerCase().includes(fTerm));

    const pageData = histArr.slice((pageState.uploadHist - 1) * PAGE_SIZE, pageState.uploadHist * PAGE_SIZE);
    let tbody = document.getElementById('tableBodyUploadHist');
    if(pageData.length === 0) tbody.innerHTML = `<tr><td colspan="4" class="text-center py-4 text-muted"><i class="bi bi-inbox fs-4 d-block mb-1"></i>Belum ada data transaksi.</td></tr>`;
    else tbody.innerHTML = pageData.map(h => `<tr><td><span class="badge ${h.type==='GL'?'bg-primary':'bg-success'} rounded-pill shadow-sm px-3"><i class="bi ${h.type==='GL'?'bi-file-earmark-text':'bi-receipt'}"></i> Data ${h.type}</span></td><td class="fw-bold text-secondary">${h.date}</td><td><span class="badge bg-light text-dark border rounded-pill">${h.data.length.toLocaleString('id-ID')} Transaksi</span></td><td><button class="btn btn-sm btn-outline-primary rounded-pill fw-bold shadow-sm bouncy-hover" style="font-size:0.7rem" onclick="openHistoryDetail('${h.type}_${h.date}')"><i class="bi bi-eye"></i> Rincian</button></td></tr>`).join('');
    document.getElementById('paginationUploadHist').innerHTML = renderPagination(histArr.length, pageState.uploadHist, PAGE_SIZE, 'uploadHist');
}

function openHistoryDetail(key) {
    detailType = key.split('_')[0]; currentDetailData = globalHistMap.get(key).data; 
    document.getElementById('histDetailTitle').innerText = `${detailType} - ${key.split('_')[1]}`;
    document.getElementById('histDetailSearch').value = ''; pageState.histDetail = 1;
    renderHistoryDetailTable(); new bootstrap.Modal(document.getElementById('historyDetailModal')).show();
}

function renderHistoryDetailTable() {
    let term = document.getElementById('histDetailSearch').value.toLowerCase();
    let filtered = currentDetailData.filter(r => String(r[3]).toLowerCase().includes(term) || String(r[2]).toLowerCase().includes(term));
    document.getElementById('histDetailCount').innerText = filtered.length;
    const thead = document.getElementById('histDetailThead'); const tbody = document.getElementById('histDetailTbody');
    thead.innerHTML = detailType === 'GL' ? `<tr><th>ATM</th><th>Resi</th><th>Nominal</th><th>Jenis Transaksi</th><th>Referensi</th></tr>` : `<tr><th>ATM</th><th>Resi</th><th>Nominal</th><th>Status Mesin</th></tr>`;
    let pageData = filtered.slice((pageState.histDetail - 1) * PAGE_SIZE, pageState.histDetail * PAGE_SIZE);
    if (pageData.length === 0) tbody.innerHTML = `<tr><td colspan="5" class="text-center py-4 text-muted small"><i class="bi bi-emoji-smile fs-4 d-block mb-1"></i> Tidak ada transaksi yang cocok.</td></tr>`;
    else tbody.innerHTML = pageData.map(r => detailType === 'GL' ? `<tr><td><span class="badge bg-secondary rounded-pill">${r[2]}</span></td><td class="fw-bold">${r[3]}</td><td class="text-primary fw-bold">${formatRp(r[4])}</td><td><span class="badge bg-light text-secondary border rounded-pill">${r[5]}</span></td><td><small class="text-muted">${r[6] || '-'}</small></td></tr>` : `<tr><td><span class="badge bg-secondary rounded-pill">${r[2]}</span></td><td class="fw-bold">${r[3]}</td><td class="text-primary fw-bold">${formatRp(r[4])}</td><td><span class="badge rounded-pill px-3 py-1 ${String(r[5]).includes('SUKSES') ? 'bg-success-subtle text-success' : String(r[5]).includes('GAGAL') ? 'bg-danger-subtle text-danger' : 'bg-light text-secondary'}">${r[5]}</span></td></tr>`).join('');
    document.getElementById('histDetailPagination').innerHTML = renderPagination(filtered.length, pageState.histDetail, PAGE_SIZE, 'histDetail');
}

// ==========================================
// 4. ANALISA SELISIH (AI MATCHER & HIERARKI)
// ==========================================


// --- FUNGSI PELINDUNG (PENCEGAH FALSE POSITIVE) ---
function bersihkanDataPalsu(selisihDataRaw) {
    if (!selisihDataRaw || !databaseData || !databaseData.gl || !databaseData.ej) return selisihDataRaw;
    
    // Buat index pencarian super cepat
    let glIndex = new Map();
    databaseData.gl.forEach(r => {
        // Gabungkan Mesin + Resi murni angka
        let key = String(r[2]).trim() + "_" + String(r[3]).replace(/\D/g, ''); 
        glIndex.set(key, Math.abs(parseFloat(r[4]) || 0));
    });

    let ejIndex = new Map();
    databaseData.ej.forEach(r => {
        // Gabungkan Mesin + Resi murni angka (Hanya yg SUKSES)
        if (String(r[5]).toUpperCase() === 'SUKSES') {
            let key = String(r[2]).trim() + "_" + String(r[3]).replace(/\D/g, ''); 
            ejIndex.set(key, Math.abs(parseFloat(r[4]) || 0));
        }
    });

    // Saring laporan selisih
    return selisihDataRaw.filter(row => {
        let isBelum = String(row[5]).toLowerCase() === 'belum';
        if (!isBelum) return true; // Biarkan data yang sudah selesai (History)

        let atm = String(row[1]).trim();
        let resi = String(row[2]).replace(/\D/g, '');
        let nominal = Math.abs(parseFloat(row[3]) || 0);
        let jenis = String(row[4]).toUpperCase();
        let key = atm + "_" + resi;

        // Cek SILANG (Double Validation)
        if (jenis === 'SELISIH KURANG') {
            // Laporan: Uang keluar di EJ, tapi tak terpotong di GL
            // Jika kenyataannya di GL ada potongannya (nominal sama), maka ini ALARM PALSU!
            if (glIndex.has(key) && glIndex.get(key) === nominal) return false; 
        } else if (jenis === 'SELISIH LEBIH') {
            // Laporan: Terpotong di GL, tapi uang tidak keluar di EJ
            // Jika kenyataannya di EJ tercatat sukses keluar (nominal sama), maka ini ALARM PALSU!
            if (ejIndex.has(key) && ejIndex.get(key) === nominal) return false;
        }
        
        return true; // Lolos filter (memang benar-benar selisih)
    });
}

// --------------------------------------------------

async function triggerAnalysis() {
    if (window.__atm129AnalysisRunning) {
        PlayfulAlert.fire('Analisa Sedang Berjalan', 'Tunggu proses analisa yang sedang berlangsung. Hindari menjalankan proses yang sama berulang kali.', 'info');
        return;
    }
    window.__atm129AnalysisRunning = true;
    const runButton = document.getElementById('btnRunAnalisa');
    const oldButtonHtml = runButton ? runButton.innerHTML : '';
    if (runButton) { runButton.disabled = true; runButton.setAttribute('aria-busy', 'true'); runButton.innerHTML = '<span class="spinner-border spinner-border-sm me-2" aria-hidden="true"></span>Memproses analisa…'; }
    showProgressAlert('Analisa AI Berjalan...', 'Analisa mencocokkan data GL dan EJ periode aktif serta bulan di sekitarnya. Data besar dapat memerlukan waktu lebih lama; jangan tutup halaman atau klik berulang kali.');
    startFakeProgress(92);
    
    try {
        const result = await apiCall('analyze');
        stopFakeProgress();
        
        setTimeout(() => {
            if(result && result.success) {
                const alertMsg = result.data.infoMsg ? result.data.infoMsg : "Perhitungan bulan ini berhasil dimuat.";
                const iconType = alertMsg.includes('ditangguhkan') ? 'info' : 'success';
                PlayfulAlert.fire('Analisa Selesai', alertMsg, iconType);
                
                // [TINDAKAN]: Saring data dari backend sebelum ditampilkan
                let rawData = result.data.tableData;
                globalSelisihData = bersihkanDataPalsu(rawData); 
                
                renderSelisihTablesFiltered(); 
            } else PlayfulAlert.fire('Gagal', result ? result.message : 'Koneksi terputus', 'error');
        }, 500);
    } catch (err) { 
        Swal.close();
        PlayfulAlert.fire('Analisa Belum Terverifikasi', err.message || String(err), 'error'); 
    } finally {
        stopFakeProgress();
        window.__atm129AnalysisRunning = false;
        if (runButton) { runButton.disabled = false; runButton.removeAttribute('aria-busy'); runButton.innerHTML = oldButtonHtml || '<i class="bi bi-lightning-charge-fill me-2"></i>Jalankan Analisa'; }
    }
}

async function fetchSelisihData(period = getActivePeriod()) {
    try {
        const resultSelisih = await apiCall('getSelisih', null, period);
        const resultOpname = await apiCall('getOpname', null, period);
        
        if(resultSelisih && resultSelisih.success) {
            // [TINDAKAN]: Saring data saat pertama kali aplikasi dibuka
            globalSelisihData = bersihkanDataPalsu(resultSelisih.data); 
        }
        if(resultOpname && resultOpname.success) globalOpnameData = resultOpname.data;
        
        let dAtms = new Set(), dResis = new Set(), dNoms = new Set();
        (globalSelisihData||[]).forEach(r => { dAtms.add(String(r[1]).trim()); dResis.add(String(r[2]).trim()); dNoms.add(parseFloat(r[3])); });
        populateDatalist('dl-atm', dAtms); populateDatalist('dl-resi', dResis); populateDatalist('dl-nominal', dNoms);
        renderSelisihTablesFiltered();
        renderCalendar();
        renderDashboard();
    } catch (err) { console.error("Error Fetch Selisih:", err); throw err; }
}

function renderSelisihTablesFiltered() {
    if (!globalSelisihData) return;
    const fResi = document.getElementById('filterResiAn').value.toLowerCase(); const fAtm = document.getElementById('filterAtmAn').value.toLowerCase();
    const fNom = document.getElementById('filterNominalAn').value; const sortDate = document.getElementById('sortDateAn').value;
    const activeAnFilters = [fResi, fAtm, fNom].filter(Boolean).length;
    const btnResetAn = document.getElementById('btnResetAnalisaFilter');
    const badgeAn = document.getElementById('badgeFilterAnalisa');
    if (btnResetAn) btnResetAn.classList.toggle('d-none', activeAnFilters === 0);
    if (badgeAn) { badgeAn.textContent = activeAnFilters; badgeAn.classList.toggle('d-none', activeAnFilters === 0); }

    let filteredData = globalSelisihData.filter(row => {
        let match = true;
        if(fResi) match = match && String(row[2]).toLowerCase().includes(fResi);
        if(fAtm) match = match && String(row[1]).toLowerCase().includes(fAtm);
        if(fNom) match = match && String(row[3]) === fNom;
        return match;
    });

    filteredData.sort((a, b) => sortDate === 'desc' ? new Date(b[0]) - new Date(a[0]) : new Date(a[0]) - new Date(b[0]));

    const lebihArr = filteredData.filter(row => row[4] === 'SELISIH LEBIH' && String(row[5]).toLowerCase() === 'belum');
    const kurangArr = filteredData.filter(row => row[4] === 'SELISIH KURANG' && String(row[5]).toLowerCase() === 'belum');
    const selesaiArr = filteredData.filter(row => String(row[5]).toLowerCase() !== 'belum');

    const totLebih = lebihArr.reduce((sum, row) => sum + parseFloat(row[3]), 0); const totKurang = kurangArr.reduce((sum, row) => sum + parseFloat(row[3]), 0);
    const totSelesai = selesaiArr.reduce((sum, row) => sum + parseFloat(row[3]), 0); const totSemua = totSelesai + totLebih + totKurang;

    document.getElementById('totalLebihRp').innerText = formatRp(totLebih); document.getElementById('totalKurangRp').innerText = formatRp(totKurang);
    document.getElementById('countLebih').innerText = lebihArr.length; document.getElementById('countKurang').innerText = kurangArr.length;
    document.getElementById('hierarki-tot-selisih').innerText = formatRp(totSemua); document.getElementById('hierarki-tot-selesai').innerText = formatRp(totSelesai);
    document.getElementById('hierarki-tot-belum').innerText = formatRp(totLebih + totKurang); document.getElementById('hierarki-progress').style.width = `${totSemua === 0 ? 0 : (totSelesai / totSemua) * 100}%`;

    let baUsageMap = new Map();
    selesaiArr.forEach(r => {
        let reason = String(r[6] || ''); let nominalTerpakai = parseFloat(r[3]) || 0; let atmTerpakai = String(r[1]).trim();
        let match = reason.match(/tanggal (\d{4}-\d{2}-\d{2})/);
        if (match) { let key = `${match[1]}_${atmTerpakai}`; baUsageMap.set(key, (baUsageMap.get(key) || 0) + nominalTerpakai); }
    });

    const renderTable = (arr, type, pageKey) => {
        const pageData = arr.slice((pageState[pageKey] - 1) * PAGE_SIZE, pageState[pageKey] * PAGE_SIZE);
        if(pageData.length === 0) return `<tr><td colspan="7" class="text-center py-5 text-muted small"><i class="bi bi-emoji-smile fs-4 d-block mb-1"></i> Data bersih/tidak ditemukan.</td></tr>`;
        
        return pageData.map(row => {
            const tglTrxStr = String(row[0] || '').substring(0,10); const nominalSelisih = parseFloat(row[3]); const atmTrx = String(row[1]).trim();
            const rawStr = encodeURIComponent(JSON.stringify(row)); let aiBadgeHtml = ''; let aiSaranTeks = ''; 
            
            if (type === 'belum' && typeof globalOpnameData !== 'undefined' && globalOpnameData.length > 0) {
                let sortedOpname = [...globalOpnameData].sort((a,b) => new Date(String(a[1]).replace(' ', 'T')) - new Date(String(b[1]).replace(' ', 'T')));
                let trxTime = new Date(tglTrxStr + "T00:00:00").getTime(); const extNum = (str) => String(str).replace(/\D/g, '');
                
                let matchedBA = sortedOpname.find(ba => {
                    let tglBA_str = String(ba[1]).substring(0,10); let baTime = new Date(tglBA_str + "T00:00:00").getTime(); let totalFisik = parseFloat(ba[7]) || 0; 
                    let keyBA = `${tglBA_str}_${String(ba[2]).trim()}`; let terpakai = baUsageMap.get(keyBA) || 0;
                    if (extNum(ba[2]) !== extNum(atmTrx) || baTime < trxTime || Math.abs(totalFisik) - terpakai < nominalSelisih) return false;
                    return (row[4] === 'SELISIH LEBIH' && totalFisik > 0) || (row[4] === 'SELISIH KURANG' && totalFisik < 0);
                });
                if (matchedBA) {
                    let tglMatched = String(matchedBA[1]).substring(0,10);
                    let keyMatched = `${tglMatched}_${String(matchedBA[2]).trim()}`;
                    let totalFisikBA = Math.abs(parseFloat(matchedBA[7]) || 0);
                    let terpakaiBA = baUsageMap.get(keyMatched) || 0;
                    let sisaKuotaBA = Math.max(0, totalFisikBA - terpakaiBA);
                    aiSaranTeks = `Selesai: Kompensasi selisih tercakup dalam Berita Acara Opname fisik ATM tanggal ${tglMatched}.`;
                    const baInfoPayload = encodeURIComponent(JSON.stringify({ tgl: tglMatched, atm: String(matchedBA[2]).trim(), totalFisik: totalFisikBA, terpakai: terpakaiBA, sisa: sisaKuotaBA, nominalKasus: nominalSelisih }));
                    aiBadgeHtml = `<div class="mt-1"><button type="button" class="badge bg-warning text-dark border border-warning shadow-sm rounded-pill bouncy-hover" style="font-size:0.65rem; cursor:pointer;" onclick="event.stopPropagation(); showAiMatchDetail('${baInfoPayload}', '${rawStr}', '${encodeURIComponent(aiSaranTeks)}')" title="Klik untuk melihat sisa kuota BA Opname ${tglMatched}"><i class="bi bi-robot text-primary"></i> <b>Saran AI:</b> Pakai BA ${tglMatched} (Sisa ${formatRp(sisaKuotaBA)})</button></div>`;
                }
            }

            let actionBtn = type === 'belum' 
                ? `<button class="btn btn-sm btn-success rounded-pill fw-bold shadow-sm bouncy-hover text-nowrap" style="font-size:0.7rem" onclick="event.stopPropagation(); openResolveModal('${rawStr}', '${encodeURIComponent(aiSaranTeks)}')"><i class="bi bi-check2-circle"></i> Selesaikan</button>` 
                : `<button class="btn btn-sm btn-outline-danger rounded-pill fw-bold me-1 shadow-sm bouncy-hover text-nowrap" style="font-size:0.7rem" onclick="event.stopPropagation(); revertSelisih('${rawStr}')"><i class="bi bi-arrow-counterclockwise"></i> Batal</button><button class="btn btn-sm btn-dark rounded-pill shadow-sm bouncy-hover text-nowrap" style="font-size:0.7rem" onclick="event.stopPropagation(); generateBA('${rawStr}')"><i class="bi bi-printer"></i> B/A</button>`;

            const rowKey = `${tglTrxStr}|${atmTrx}|${String(row[2]).trim()}`;
            const isChecked = window.__analisaSelectedKeys && window.__analisaSelectedKeys.has(rowKey);
            const safeResiCopy = String(row[2] || '').replace(/'/g, "\'");
            return `<tr class="align-middle" style="cursor:pointer;" onclick="showDetailPopup('${rawStr}')"><td class="text-center mobile-check-cell" data-label="Pilih" onclick="event.stopPropagation()"><input type="checkbox" class="form-check-input analisa-row-check" data-tab="${pageKey}" data-key="${rowKey.replace(/"/g,'&quot;')}" ${isChecked ? 'checked' : ''} onchange="toggleAnalisaRow('${rowKey.replace(/'/g,"\'")}', this.checked)"></td><td class="fw-medium text-secondary" data-label="Tanggal" style="font-size:0.75rem">${tglTrxStr}</td><td data-label="Mesin"><span class="badge bg-secondary shadow-sm rounded-pill">${row[1]}</span></td><td class="fw-bold" data-label="No. Resi"><span>${row[2]}</span><button type="button" class="btn-copy-inline" onclick="event.stopPropagation(); copyQuickText('${safeResiCopy}', 'No. Resi')" title="Salin No. Resi"><i class="bi bi-clipboard"></i></button></td><td class="text-primary fw-bold tabular-nums" data-label="Nominal">${formatRp(nominalSelisih)}</td><td data-label="Keterangan"><small class="text-muted d-block text-truncate" style="max-width:180px;">${row[6]}</small>${aiBadgeHtml}</td><td data-label="Aksi">${actionBtn}</td></tr>`;
        }).join('');
    };

    document.getElementById('tableBodyLebih').innerHTML = renderTable(lebihArr, 'belum', 'analisaLebih'); document.getElementById('paginationAnalisaLebih').innerHTML = renderPagination(lebihArr.length, pageState.analisaLebih, PAGE_SIZE, 'analisaLebih');
    document.getElementById('tableBodyKurang').innerHTML = renderTable(kurangArr, 'belum', 'analisaKurang'); document.getElementById('paginationAnalisaKurang').innerHTML = renderPagination(kurangArr.length, pageState.analisaKurang, PAGE_SIZE, 'analisaKurang');
    document.getElementById('tableBodySelesai').innerHTML = renderTable(selesaiArr, 'selesai', 'analisaSelesai'); document.getElementById('paginationAnalisaSelesai').innerHTML = renderPagination(selesaiArr.length, pageState.analisaSelesai, PAGE_SIZE, 'analisaSelesai');
}

// ==========================================
// 5. PENYELESAIAN (INSTA-SYNC) & B/A PDF
// ==========================================

// Variabel global sementara untuk menyimpan nama petugas lama (jika sedang mode edit)
let tempStoredNames = {};

function openResolveModal(rawStr, encodedSaran = '') {
    activeResolveRow = JSON.parse(decodeURIComponent(rawStr)); 
    let saranText = encodedSaran ? decodeURIComponent(encodedSaran) : ''; 
    let nominal = formatRp(activeResolveRow[3]); 
    let tglTrx = String(activeResolveRow[0]).substring(0,10);
    let jenisSelisih = String(activeResolveRow[4]).toUpperCase();
    
    document.getElementById('resolveInfoBox').innerHTML = `<h6 class="fw-bold mb-1"><i class="bi bi-info-circle"></i> Info Transaksi</h6><p class="mb-1 small">ATM: <b>${activeResolveRow[1]}</b> | Tgl: <b>${tglTrx}</b> | Resi: <b>${activeResolveRow[2]}</b></p><p class="mb-1 small text-danger fw-bold">Nominal ${jenisSelisih}: ${nominal}</p>${saranText ? `<hr class="my-2"><p class="mb-0 small text-success fw-bold"><i class="bi bi-robot"></i> Rekomendasi AI: ${saranText}</p>` : ''}`;
    
    // Set default tanggal hari ini
    let today = new Date().toISOString().split('T')[0];
    document.getElementById('resTanggal').value = today;
    
    // Reset memori nama petugas
    tempStoredNames = {};

    let existingReason = activeResolveRow[6] || '';
    if (existingReason.toLowerCase() === 'belum' || existingReason === '') {
        // [MODE KASUS BARU]
        if(jenisSelisih === 'SELISIH KURANG') {
            document.getElementById('resolveReason').value = `Uang keluar, tidak terdebet di GL. Dilakukan penyelesaian selisih ATM pada mesin ${activeResolveRow[1]}`;
        } else {
            if(saranText) document.getElementById('resolveReason').value = `Transaksi ATM tidak tercatat pada EJ dengan keterangan GAGAL sehingga terjadi selisih lebih ${nominal} pada mesin ${activeResolveRow[1]}. ${saranText}`;
            else document.getElementById('resolveReason').value = `Transaksi ATM tidak tercatat pada EJ dengan keterangan COMMUNICATION ERROR sehingga terjadi selisih pada mesin ${activeResolveRow[1]}`;
        }
        document.getElementById('resRekening').value = ''; document.getElementById('resNama').value = '';
    } else { 
        // [MODE EDIT / KASUS LAMA]
        let parts = existingReason.split('|||');
        document.getElementById('resolveReason').value = parts[0].trim();
        if(parts.length > 1) {
            try {
                let detail = JSON.parse(parts[1].trim());
                document.getElementById('resRekening').value = detail.rek || '';
                document.getElementById('resNama').value = detail.nama || '';
                document.getElementById('resTrx').value = detail.trx || 'Tarik Tunai On Us';
                document.getElementById('resProblem').value = detail.problem || 'Transaksi terdebet namun uang tidak keluar';
                if(detail.tglSelesai) document.getElementById('resTanggal').value = detail.tglSelesai;
                
                // [PENTING]: Simpan nama petugas lama ke memori sementara agar tidak terhapus saat disave ulang
                tempStoredNames = {
                    pimpinan: detail.pimpinan,
                    admin: detail.admin,
                    teller: detail.teller
                };
            } catch(e){}
        }
    }
    new bootstrap.Modal(document.getElementById('resolveModal')).show();
}


async function submitResolve() {
    const reason = document.getElementById('resolveReason').value.trim(); 
    const rekening = document.getElementById('resRekening').value.trim() || "-"; 
    const nama = document.getElementById('resNama').value.trim().toUpperCase() || "-"; 
    const trx = document.getElementById('resTrx').value; 
    const problem = document.getElementById('resProblem').value;
    const tglSelesai = document.getElementById('resTanggal').value;

    if(!reason || !tglSelesai) return PlayfulAlert.fire('Tunggu dulu!', 'Harap isi Tanggal dan Keterangan penyelesaian.', 'warning');
    
    const tglSafe = String(activeResolveRow[0]).substring(0,10); 
    const atmSafe = String(activeResolveRow[1]).trim(); 
    const resiSafe = String(activeResolveRow[2]).trim();

   // [PERBAIKAN]: Prioritaskan nama sejarah (jika sedang mengedit), jika kasus baru ambil nama dari Config
    let currentPimpinan = tempStoredNames.pimpinan || globalConfig.cfgPimpinan || 'ENDY PRATAMA';
    let currentAdmin = tempStoredNames.admin || globalConfig.cfgAdmin || 'SUCI AINUL FITRI';
    let currentTeller = tempStoredNames.teller || globalConfig['cfgTeller_' + atmSafe.toUpperCase()] || 'TELLER AKTIF';
    
    // Simpan tanggal penyelesaian beserta nama petugas di dalam JSON agar permanen
    let detailJSON = {
        rek: rekening, 
        nama: nama, 
        trx: trx, 
        problem: problem, 
        tglSelesai: tglSelesai,
        pimpinan: currentPimpinan,
        admin: currentAdmin,
        teller: currentTeller
    };
    
    let finalKeterangan = `${reason} ||| ${JSON.stringify(detailJSON)}`;
    bootstrap.Modal.getInstance(document.getElementById('resolveModal')).hide();
    
    const payload = { tanggal: tglSafe, atm: atmSafe, resi: resiSafe, status: 'Selesai', keterangan: finalKeterangan };
    
    PlayfulAlert.fire({ title: 'Menyimpan Data...', allowOutsideClick: false }); PlayfulAlert.showLoading();
    try {
        const result = await apiCall('updateSelisih', payload);
        if(result && result.success) {
            PlayfulAlert.close();
            let targetRow = globalSelisihData.find(r => String(r[0]).substring(0,10) === tglSafe && String(r[1]).trim() === atmSafe && String(r[2]).trim() === resiSafe);
            if (targetRow) { targetRow[5] = 'Selesai'; targetRow[6] = finalKeterangan; }
            activeResolveRow[5] = 'Selesai'; activeResolveRow[6] = finalKeterangan; 
            renderSelisihTablesFiltered(); renderOpnameTable(); renderDashboard();
            generateBA(encodeURIComponent(JSON.stringify(activeResolveRow))); 
        } else PlayfulAlert.fire('Gagal', 'Gagal update ke database', 'error');
    } catch (err) { PlayfulAlert.fire('Error', err.toString(), 'error'); }
}

function generateBA(rawStr) {
    const row = JSON.parse(decodeURIComponent(rawStr)); 
    const tglTrx = String(row[0]).substring(0,10); const atmId = row[1]; const resi = row[2]; const nominalRaw = formatRp(row[3]);
    let reasonText = row[6] || ''; 
    let detail = {rek: ".......", nama: ".......", trx: "Tarik Tunai On Us", problem: "Transaksi terdebet namun uang tidak keluar", tglSelesai: new Date().toISOString().split('T')[0]};
    
    if (reasonText.includes('|||')) { 
        let parts = reasonText.split('|||'); reasonText = parts[0].trim(); 
        try { detail = { ...detail, ...JSON.parse(parts[1].trim()) }; } catch(e){} 
    }

    let dateObj = new Date(detail.tglSelesai); 
    let hariArr = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"]; 
    let bulanArr = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
    let tglCetak = `${dateObj.getDate()} ${bulanArr[dateObj.getMonth()]} ${dateObj.getFullYear()}`;
    
    let namaCabang = globalConfig.cfgCabang || 'Kantor Cabang Pembantu Babulu'; let kota = namaCabang.replace('Kantor Cabang Pembantu', '').replace('Kantor Cabang', '').trim();
    
    document.getElementById('cetak_cabang').innerText = namaCabang; document.getElementById('cetak_alamat').innerText = globalConfig.cfgAlamat || 'Jl. Propinsi KM. 48 RT. 05 RW. 02';
    
    // [PERBAIKAN]: Tarik nama dari riwayat JSON (detail.pimpinan dkk), jika tidak ada baru panggil pengaturan hari ini
    document.getElementById('cetak_pimpinan').innerText = detail.pimpinan || globalConfig.cfgPimpinan || 'ENDY PRATAMA'; 
    document.getElementById('cetak_admin').innerText = detail.admin || globalConfig.cfgAdmin || 'SUCI AINUL FITRI';
    document.getElementById('cetak_teller').innerText = detail.teller || globalConfig['cfgTeller_' + atmId.toUpperCase()] || 'TELLER AKTIF';
    
    document.getElementById('cetak_kota').innerText = kota; document.getElementById('cetak_tgl_ttd').innerText = tglCetak;
    document.getElementById('cetak_atm_judul').innerText = atmId; document.getElementById('cetak_hari').innerText = hariArr[dateObj.getDay()];
    document.getElementById('cetak_tgl').innerText = tglCetak; document.getElementById('cetak_atm').innerText = `${atmId} (${namaCabang})`;
    document.getElementById('cetak_nominal').innerText = nominalRaw; document.getElementById('cetak_rek').innerText = detail.rek;
    document.getElementById('cetak_nama').innerText = detail.nama; 
    
    // Simpan metadata terpisah untuk nama file PDF (kolom cetak tetap mengikuti format BA).
    const baPrintArea = document.getElementById('printBAPenyelesaianArea');
    if (baPrintArea) { baPrintArea.dataset.resi = resi; baPrintArea.dataset.atmId = atmId; baPrintArea.dataset.baDate = detail.tglSelesai || tglTrx; }
    // Format BA yang sudah digunakan: gabungan resi dan ID ATM.
    document.getElementById('cetak_resi').innerText = resi + atmId; 
    
    document.getElementById('cetak_trx').innerText = detail.trx; document.getElementById('cetak_problem').innerText = detail.problem;
    document.getElementById('cetak_jurnal_ket').innerText = detail.problem; document.getElementById('cetak_keterangan').innerText = reasonText;
    document.getElementById('cetak_kredit_rek').innerText = detail.rek; document.getElementById('cetak_kredit_nama').innerText = detail.nama; document.getElementById('cetak_jurnal_nom').innerText = nominalRaw;
    
    // [PERBAIKAN 2]: Menarik Rekening Penampungan Dinamis yang sudah dipisah (Tanpa split lagi)
    let rekNomor = globalConfig.cfgRekDebet || '1299000105';
    let rekNama = globalConfig.cfgNamaDebet || 'KWJBN SGR-ATM DLM PENYELESAIAN';
    
    let debetContainer = document.getElementById('cetak_debet_rek_container');
    if (debetContainer) {
        debetContainer.innerHTML = `${rekNomor}<br><small>${rekNama}</small>`;
    }
    
    // Sinkronkan data ke format formulir fisik 3 ply (sheet Excel BALIKIN ATM).
    populateBA3PlyTemplate({
        atmId, resi, nominalRaw, detail, reasonText, tglCetak, kota,
        rekDebet: rekNomor, namaDebet: rekNama
    });

    // Set QR Code Verifikasi B/A Penyelesaian mengarah ke Frontend
    let frontendUrl = window.location.origin + window.location.pathname;
    let qrData = encodeURIComponent(`${frontendUrl}?verify=ba&resi=${resi}&atm=${atmId}`);
    document.getElementById('qrBAPenyelesaian').src = `https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=${qrData}`;

    new bootstrap.Modal(document.getElementById('beritaAcaraModal')).show();
}


function populateBA3PlyTemplate(data) {
    const set = (id, value) => {
        const el = document.getElementById(id);
        if (el) el.textContent = value == null ? '' : String(value);
    };
    const safe = (v, fallback = '—') => String(v == null || v === '' ? fallback : v);
    const leftLogo = document.getElementById('cetakKop_logoKiri1');
    const rightLogo = document.getElementById('cetakKop_logoKanan1');
    const targetLeft = document.getElementById('cetak3PlyLogoKiri');
    const targetRight = document.getElementById('cetak3PlyLogoKanan');
    if (targetLeft && leftLogo && leftLogo.src && leftLogo.style.display !== 'none') targetLeft.src = leftLogo.src;
    if (targetRight && rightLogo && rightLogo.src && rightLogo.style.display !== 'none') targetRight.src = rightLogo.src;

    const branch = globalConfig.cfgCabang || 'Kantor Cabang Pembantu Babulu';
    const branchUpper = branch.toUpperCase();
    const city = document.getElementById('cetak_kota')?.innerText || branch.replace(/Kantor Cabang Pembantu|Kantor Cabang/ig, '').trim() || 'Babulu';
    const amount = safe(data.nominalRaw, '0');
    set('cetak3PlyCabang', branchUpper);
    set('cetak3PlyCabangFooter', branchUpper);
    set('cetak3PlyAtmTitle', safe(data.atmId, 'ATM'));
    set('cetak3PlyRek', safe(data.detail?.rek));
    set('cetak3PlyNama', safe(data.detail?.nama));
    set('cetak3PlyResi', `${safe(data.resi, '')}${safe(data.atmId, '')}`.trim());
    set('cetak3PlyTrx', safe(data.detail?.trx));
    set('cetak3PlyProblem', safe(data.detail?.problem));
    set('cetak3PlyNominalLabel', `Selisih: ${amount}.-`);
    set('cetak3PlyKeterangan', safe(data.reasonText, 'Penyelesaian selisih ATM'));
    set('cetak3PlyDebetRek', safe(data.rekDebet, '1299000105'));
    set('cetak3PlyDebetNama', safe(data.namaDebet, 'KWJBN SGR-ATM DLM PENYELESAIAN'));
    set('cetak3PlyKreditRek', safe(data.detail?.rek));
    set('cetak3PlyKreditNama', safe(data.detail?.nama));
    set('cetak3PlyJurnalNominal', amount);
    set('cetak3PlyJurnalKet', safe(data.detail?.problem));
    set('cetak3PlyKota', city);
    set('cetak3PlyTanggal', safe(data.tglCetak));
    set('cetak3PlyAdmin', safe(data.detail?.admin || globalConfig.cfgAdmin, 'FISTRI ARIANDINI'));
    set('cetak3PlyTeller', safe(data.detail?.teller || globalConfig['cfgTeller_' + String(data.atmId).toUpperCase()], 'SUCI AINUL FITRI'));
    set('cetak3PlyPimpinan', safe(data.detail?.pimpinan || globalConfig.cfgPimpinan, 'ENDY PRATAMA'));
}

function cetakBA3Ply(event = null) {
    if (event) event.preventDefault();
    const area = document.getElementById('printBA3PlyArea');
    if (!area) return;
    const originalParent = area.parentNode;
    const originalNext = area.nextSibling;
    const originalDisplay = area.style.display;
    const originalTitle = document.title;
    const originalBodyClass = document.body.classList.contains('ba3ply-printing');
    const printStyle = document.createElement('style');
    // Margin dari BALIKIN ATM: L 0.42", R 0.34", T 0.28", B 0.75".
    // Size:auto sengaja dipakai karena workbook tidak menyimpan ukuran kertas.
    printStyle.id = 'ba3PlyPageRule';
    printStyle.textContent = '@page { size: auto; margin: 7.112mm 8.636mm 19.05mm 10.668mm; }';
    document.head.appendChild(printStyle);

    const suggested = getBeritaAcaraPdfFilename('printBAPenyelesaianArea').replace(/^BA_Penyelesaian_ATM_/, 'Form_3Ply_BA_ATM_');
    document.title = suggested;
    area.style.display = 'block';
    area.setAttribute('aria-hidden', 'false');
    document.body.appendChild(area);
    document.body.classList.add('ba3ply-printing');

    const hidden = [];
    Array.from(document.body.children).forEach(el => {
        if (el !== area && !['SCRIPT', 'STYLE', 'LINK'].includes(el.tagName)) {
            hidden.push({el, display: el.style.display});
            el.style.display = 'none';
        }
    });

    let restored = false;
    const restore = () => {
        if (restored) return;
        restored = true;
        hidden.forEach(item => item.el.style.display = item.display);
        if (originalNext && originalNext.parentNode === originalParent) originalParent.insertBefore(area, originalNext);
        else originalParent.appendChild(area);
        area.style.display = originalDisplay;
        area.setAttribute('aria-hidden', 'true');
        if (!originalBodyClass) document.body.classList.remove('ba3ply-printing');
        document.title = originalTitle;
        printStyle.remove();
        window.removeEventListener('afterprint', restore);
    };
    window.addEventListener('afterprint', restore);
    setTimeout(() => {
        window.print();
        setTimeout(restore, 900);
    }, 150);
}

function previewBAOpname() {
    let atmId = document.getElementById('opAtmId').value || "......."; let waktuInput = document.getElementById('opWaktu').value;
    if (!waktuInput) return PlayfulAlert.fire('Oops!', 'Isi waktu pelaksanaan dulu ya.', 'warning');
    let dateObj = new Date(waktuInput); let hariArr = ["MINGGU", "SENIN", "SELASA", "RABU", "KAMIS", "JUMAT", "SABTU"]; let bulanArr = ["JANUARI", "FEBRUARI", "MARET", "APRIL", "MEI", "JUNI", "JULI", "AGUSTUS", "SEPTEMBER", "OKTOBER", "NOVEMBER", "DESEMBER"];
    let sSblm = parseRupiahInput(document.getElementById('opSysSebelum').value); let sTmbh = parseRupiahInput(document.getElementById('opSysTambah').value); let fisik = parseRupiahInput(document.getElementById('opFisik').value);
    let selisih = fisik - sSblm; 
    
    let namaCabang = globalConfig.cfgCabang || 'Kantor Cabang Pembantu Babulu'; 
    let upperCabang = namaCabang.toUpperCase();
    
    function safeSet(id, val) { let el = document.getElementById(id); if (el) el.innerText = val; }

    safeSet('cetakOp_cabang_header', upperCabang);
    safeSet('cetakOp_cabang_sub', upperCabang);
    safeSet('cetakOp_cabang', upperCabang); 
    safeSet('cetakOp_cabang_text', namaCabang);
    safeSet('cetakOp_cabang_text2', namaCabang);
    safeSet('cetakOp_alamat', globalConfig.cfgAlamat || 'Jl. Propinsi KM. 48 RT. 05 RW. 02');
    
    // [PREVIEW]: Wajib tarik nama dari Pengaturan Aktif hari ini
    safeSet('cetakOp_petugasTellerName', globalConfig['cfgTeller_' + atmId.toUpperCase()] || 'SUCI AINUL FITRI');
    safeSet('cetakOp_petugasAdminName', globalConfig.cfgAdmin || 'FISTRI ARIANDINI');
    
    let inputSecurity = document.getElementById('opSecurityName') ? document.getElementById('opSecurityName').value.trim() : '';
    safeSet('cetakOp_petugasSecurityName', inputSecurity || globalConfig.cfgSecurity || 'DADAN');
    safeSet('cetakOp_pimpinanName', globalConfig.cfgPimpinan || 'ENDY PRATAMA');
    safeSet('cetakOp_pimpinanJabatan', `Pemimpin ${namaCabang}`);

    safeSet('cetakHari', hariArr[dateObj.getDay()]); 
    safeSet('cetakTgl', `${dateObj.getDate()} ${bulanArr[dateObj.getMonth()]} ${dateObj.getFullYear()}`);
    safeSet('cetakJam', dateObj.toTimeString().substring(0,5)); 
    safeSet('cetakAtm', `${atmId.toUpperCase()} (${namaCabang})`);
    const opnamePrintArea = document.getElementById('printBAOpnameArea');
    if (opnamePrintArea) opnamePrintArea.dataset.atmId = atmId.toUpperCase();
    
    safeSet('cetakSysSebelum', formatNum(sSblm)); 
    safeSet('cetakSysTambah', formatNum(sTmbh)); 
    safeSet('cetakSysTotal', formatNum(sTmbh)); 
    
    safeSet('cetakFisik', formatNum(fisik)); 
    safeSet('cetakKurang', formatNum(selisih < 0 ? Math.abs(selisih) : 0)); 
    safeSet('cetakLebih', formatNum(selisih > 0 ? selisih : 0));
    
    // Set QR Code Dinamis
    let frontendUrl = window.location.origin + window.location.pathname;
    let tglTrx = String(waktuInput).substring(0,10);
    let qrData = encodeURIComponent(`${frontendUrl}?verify=opname&atm=${atmId}&tgl=${tglTrx}`);
    let qrEl = document.getElementById('qrBAOpname');
    if (qrEl) qrEl.src = `https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=${qrData}`;

    new bootstrap.Modal(document.getElementById('baOpnameModal')).show();
}

function printRiwayatBAOpname(rawStr) {
    const row = JSON.parse(decodeURIComponent(rawStr)); 
    let waktuInput = row[1]; let atmId = row[2]; 
    let sSblm = parseFloat(row[3]) || 0; let sTmbh = parseFloat(row[4]) || 0; 
    let fisik = parseFloat(row[6]) || 0; let selisih = parseFloat(row[7]) || 0;
    
    // [PERBAIKAN]: Coba baca data JSON nama petugas dari kolom ke-9 (Index 8) jika sudah tersedia
    let histPetugas = {};
    if (row.length > 8 && row[8]) {
        try { histPetugas = JSON.parse(row[8]); } catch(e){}
    }

    let dateObj = new Date(waktuInput.replace(' ', 'T')); 
    let hariArr = ["MINGGU", "SENIN", "SELASA", "RABU", "KAMIS", "JUMAT", "SABTU"]; 
    let bulanArr = ["JANUARI", "FEBRUARI", "MARET", "APRIL", "MEI", "JUNI", "JULI", "AGUSTUS", "SEPTEMBER", "OKTOBER", "NOVEMBER", "DESEMBER"];
    
    let namaCabang = globalConfig.cfgCabang || 'Kantor Cabang Pembantu Babulu'; 
    let upperCabang = namaCabang.toUpperCase();
    
    function safeSet(id, val) { let el = document.getElementById(id); if (el) el.innerText = val; }

    safeSet('cetakOp_cabang_header', upperCabang);
    safeSet('cetakOp_cabang_sub', upperCabang);
    safeSet('cetakOp_cabang', upperCabang); 
    safeSet('cetakOp_cabang_text', namaCabang);
    safeSet('cetakOp_cabang_text2', namaCabang);
    safeSet('cetakOp_alamat', globalConfig.cfgAlamat || 'Jl. Propinsi KM. 48 RT. 05 RW. 02');
    
    // [PERBAIKAN]: Prioritaskan nama sejarah dari JSON, jika kosong baru tarik dari Config
    safeSet('cetakOp_petugasTellerName', histPetugas.teller || globalConfig['cfgTeller_' + atmId.toUpperCase()] || 'SUCI AINUL FITRI');
    safeSet('cetakOp_petugasAdminName', histPetugas.admin || globalConfig.cfgAdmin || 'FISTRI ARIANDINI');
    safeSet('cetakOp_petugasSecurityName', histPetugas.security || globalConfig.cfgSecurity || 'DADAN');
    safeSet('cetakOp_pimpinanName', histPetugas.pimpinan || globalConfig.cfgPimpinan || 'ENDY PRATAMA');
    safeSet('cetakOp_pimpinanJabatan', `Pemimpin ${namaCabang}`);

    safeSet('cetakHari', hariArr[dateObj.getDay()]); 
    safeSet('cetakTgl', `${dateObj.getDate()} ${bulanArr[dateObj.getMonth()]} ${dateObj.getFullYear()}`); 
    safeSet('cetakJam', String(dateObj.toTimeString()).substring(0,5)); 
    safeSet('cetakAtm', `${atmId.toUpperCase()} (${namaCabang})`);
    const opnamePrintArea = document.getElementById('printBAOpnameArea');
    if (opnamePrintArea) opnamePrintArea.dataset.atmId = atmId.toUpperCase();
    
    safeSet('cetakSysSebelum', formatNum(sSblm)); 
    safeSet('cetakSysTambah', formatNum(sTmbh)); 
    safeSet('cetakSysTotal', formatNum(sTmbh)); 
    
    safeSet('cetakFisik', formatNum(fisik)); 
    safeSet('cetakKurang', formatNum(selisih < 0 ? Math.abs(selisih) : 0)); 
    safeSet('cetakLebih', formatNum(selisih > 0 ? selisih : 0));
    
    // Set QR Code Dinamis
    let frontendUrl = window.location.origin + window.location.pathname;
    let tglTrx = String(waktuInput).substring(0,10);
    let qrData = encodeURIComponent(`${frontendUrl}?verify=opname&atm=${atmId}&tgl=${tglTrx}`);
    let qrEl = document.getElementById('qrBAOpname');
    if (qrEl) qrEl.src = `https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=${qrData}`;

    new bootstrap.Modal(document.getElementById('baOpnameModal')).show();
}

function calcOpname() {
    let sSblm = parseRupiahInput(document.getElementById('opSysSebelum').value); 
    let sTmbh = parseRupiahInput(document.getElementById('opSysTambah').value); 
    let fisik = parseRupiahInput(document.getElementById('opFisik').value);
    
    // [PERBAIKAN]: Total Target Sistem di UI Kalkulator hanya menampilkan sTmbh
    document.getElementById('opSysTotal').innerText = formatRp(sTmbh);
    
    let selisih = fisik - sSblm; 
    let textSelisih = document.getElementById('opSelisihText'); 
    let badgeSelisih = document.getElementById('opSelisihBadge');
    let boxSelisih = document.getElementById('opSelisihBox');
    
    textSelisih.innerText = formatRp(Math.abs(selisih));
    
    if (selisih > 0) { 
        textSelisih.className = "fw-black mb-0 text-success"; 
        badgeSelisih.className = "badge bg-success rounded-pill mt-2 px-3 py-2 shadow-sm"; 
        badgeSelisih.innerHTML = "<i class='bi bi-arrow-up-circle-fill'></i> Selisih LEBIH (Uang Sisa)"; 
        boxSelisih.className = "p-3 rounded-4 text-center border mt-auto transition-all bg-success-subtle border-success-subtle";
    } 
    else if (selisih < 0) { 
        textSelisih.className = "fw-black mb-0 text-danger"; 
        badgeSelisih.className = "badge bg-danger rounded-pill mt-2 px-3 py-2 shadow-sm"; 
        badgeSelisih.innerHTML = "<i class='bi bi-arrow-down-circle-fill'></i> Selisih KURANG (Uang Hilang)"; 
        boxSelisih.className = "p-3 rounded-4 text-center border mt-auto transition-all bg-danger-subtle border-danger-subtle";
    } 
    else { 
        textSelisih.className = "fw-black mb-0 text-dark"; 
        badgeSelisih.className = "badge bg-secondary rounded-pill mt-2 px-3 py-2 shadow-sm"; 
        badgeSelisih.innerHTML = "<i class='bi bi-check-circle-fill'></i> Balance / Seimbang"; 
        boxSelisih.className = "p-3 rounded-4 text-center border mt-auto transition-all bg-secondary-subtle";
    }
    if (typeof updateOpnameSplitPreview === 'function') updateOpnameSplitPreview();
}

// ==========================================
// FUNGSI PRINT PDF (DENGAN SOFT-REFRESH ANTI FREEZE)
// ==========================================
function normalizePdfFilenamePart(value, fallback = 'Tanpa_Keterangan') {
    return String(value || fallback)
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[<>:"/\\|?*\x00-\x1F]/g, ' ')
        .replace(/[\s._-]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 70) || fallback;
}

function getBeritaAcaraPdfFilename(areaId) {
    const read = id => (document.getElementById(id)?.innerText || '').trim();
    if (areaId === 'printBAPenyelesaianArea') {
        const datePart = normalizePdfFilenamePart(read('cetak_tgl') || new Date().toISOString().slice(0, 10), 'Tanggal_Tidak_Diketahui');
        const printArea = document.getElementById(areaId);
        const resi = normalizePdfFilenamePart(printArea?.dataset.resi || read('cetak_resi'), 'Resi_Tidak_Diketahui');
        const atm = normalizePdfFilenamePart(printArea?.dataset.atmId || read('cetak_atm_judul'), 'ATM_Tidak_Diketahui');
        const ket = normalizePdfFilenamePart(read('cetak_keterangan'), 'Penyelesaian_Selisih');
        return `BA_Penyelesaian_ATM_${datePart}_Selisih_${ket}_Resi_${resi}_ATM_${atm}`;
    }
    if (areaId === 'printBAOpnameArea') {
        const datePart = normalizePdfFilenamePart(read('cetakTgl') || new Date().toISOString().slice(0, 10), 'Tanggal_Tidak_Diketahui');
        const atm = normalizePdfFilenamePart(read('cetakAtm'), 'ATM_Tidak_Diketahui');
        const ket = normalizePdfFilenamePart(read('baOpnameFilenameNote') || 'Opname_Fisik', 'Opname_Fisik');
        return `BA_Opname_ATM_${datePart}_Opname_${ket}_Mesin_ATM_${atm}`;
    }
    if (areaId === 'printPipelineArea') return `Laporan_Pipeline_${normalizePdfFilenamePart(read('pipe_periode_text'), 'Bulanan')}`;
    return `Dokumen_${normalizePdfFilenamePart(areaId, 'Berita_Acara')}`;
}

function cetakPDF(areaId, event = null) {
    if (event) event.preventDefault();

    const printArea = document.getElementById(areaId);
    if (!printArea) return;

    const originalParent = printArea.parentNode;
    const originalNextSibling = printArea.nextSibling;
    const originalTitle = document.title;
    const suggestedFilename = getBeritaAcaraPdfFilename(areaId);
    document.title = suggestedFilename;

    // 1. Kunci kertas untuk mode cetak
    printArea.classList.add('print-active-area');

    const bodyChildren = Array.from(document.body.children);
    
    // 2. Sembunyikan UI
    bodyChildren.forEach(el => {
        if (el.id !== areaId && el.tagName !== 'SCRIPT' && el.tagName !== 'STYLE' && el.tagName !== 'LINK') {
            el.classList.add('d-none-print-temp');
            el.style.display = 'none';
        }
    });

    document.body.appendChild(printArea);
    let isRestored = false;

    // 3. Fungsi Pemulihan Layar (Soft-Refresh)
    const restoreUI = () => {
        if (isRestored) return;
        isRestored = true;

        printArea.classList.remove('print-active-area');
        document.title = originalTitle;

        if (originalNextSibling) {
            originalParent.insertBefore(printArea, originalNextSibling);
        } else {
            originalParent.appendChild(printArea);
        }

        document.querySelectorAll('.d-none-print-temp').forEach(el => {
            el.classList.remove('d-none-print-temp');
            el.style.display = '';
        });

        // =======================================================
        // 🔥 SOFT-REFRESH: SAPU BERSIH LAYAR HITAM BOOTSTRAP 🔥
        // =======================================================
        // A. Hancurkan semua bayangan hitam yang nyangkut di layar
        document.querySelectorAll('.modal-backdrop').forEach(bd => bd.remove());
        
        // B. Buka kembali kunci scroll halaman
        document.body.classList.remove('modal-open');
        document.body.style.overflow = 'auto';
        document.body.style.paddingRight = '0px';
        
        // C. Tutup popup/modal secara elegan agar layar bersih
        document.querySelectorAll('.modal.show').forEach(modalEl => {
            if (typeof bootstrap !== 'undefined') {
                let modalInstance = bootstrap.Modal.getInstance(modalEl);
                if (modalInstance) modalInstance.hide();
            }
        });
        // =======================================================

        window.removeEventListener('afterprint', restoreUI);
    };

    window.addEventListener('afterprint', restoreUI);

    // 4. Eksekusi Cetak dengan Jeda Aman
    setTimeout(() => {
        window.print();
        
        // Jaring pengaman 500ms jika event afterprint gagal tertangkap browser
        setTimeout(() => {
            restoreUI();
        }, 500); 
    }, 100);
}

// Meng-ekspor isi HTML menjadi file Word (.docx)
function exportHTMLToDoc(elementId, filename = '') {
    const preHtml = "<html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'><head><meta charset='utf-8'><title>Berita Acara</title></head><body>";
    const postHtml = "</body></html>";
    const html = preHtml + document.getElementById(elementId).innerHTML + postHtml;
    
    const blob = new Blob(['\ufeff', html], { type: 'application/msword' });
    const url = 'data:application/vnd.ms-word;charset=utf-8,' + encodeURIComponent(html);
    filename = filename ? filename + '.doc' : 'Berita_Acara.doc';
    
    const downloadLink = document.createElement("a");
    document.body.appendChild(downloadLink);
    
    if(navigator.msSaveOrOpenBlob) {
        navigator.msSaveOrOpenBlob(blob, filename); // IE10+
    } else {
        downloadLink.href = url;
        downloadLink.download = filename;
        downloadLink.click();
    }
    document.body.removeChild(downloadLink);
}

async function revertSelisih(rawStr) {
    const row = JSON.parse(decodeURIComponent(rawStr));
    const confirm = await PlayfulAlert.fire({ title: 'Batalkan Selesai?', text: "Data dikembalikan ke tab Belum Selesai.", icon: 'warning', showCancelButton: true, confirmButtonText: 'Ya, Kembalikan!', cancelButtonText: 'Batal'});
    if(!confirm.isConfirmed) return;

    const tglSafe = String(row[0]).substring(0,10); const atmSafe = String(row[1]).trim(); const resiSafe = String(row[2]).trim();
    const payload = { tanggal: tglSafe, atm: atmSafe, resi: resiSafe, status: 'Belum', keterangan: row[6] };
    
    PlayfulAlert.fire({ title: 'Mengembalikan...', allowOutsideClick: false }); PlayfulAlert.showLoading();
    try {
        const result = await apiCall('updateSelisih', payload);
        if(result && result.success) { 
            PlayfulAlert.fire('Berhasil', 'Data dikembalikan.', 'success'); 
            let targetRow = globalSelisihData.find(r => String(r[0]).substring(0,10) === tglSafe && String(r[1]).trim() === atmSafe && String(r[2]).trim() === resiSafe);
            if (targetRow) targetRow[5] = 'Belum';
            renderSelisihTablesFiltered(); renderOpnameTable(); 
        }
    } catch (err) { PlayfulAlert.fire('Error', err.toString(), 'error'); }
}



function showDetailPopup(rowDataStr) {
    const row = JSON.parse(decodeURIComponent(rowDataStr));
    const tgl = String(row[0] || '').substring(0,10);
    const atm = row[1] || '-';
    const resi = String(row[2] || '-');
    let ket = row[6] || '-';
    if (ket.includes('|||')) ket = ket.split('|||')[0].trim();
    const isBelum = String(row[5] || '').toLowerCase() === 'belum';

    const offEl = document.getElementById('detailSelisihOffcanvas');
    if (offEl && typeof bootstrap !== 'undefined') {
        document.getElementById('detailOffTanggal').innerText = tgl;
        document.getElementById('detailOffAtm').innerText = atm;
        document.getElementById('detailOffResi').innerText = resi;
        document.getElementById('detailOffNominal').innerText = formatRp(row[3]);
        document.getElementById('detailOffKeterangan').innerText = ket;
        const copyBtn = document.getElementById('detailOffCopyResi');
        if (copyBtn) copyBtn.onclick = () => copyQuickText(resi, 'No. Resi');

        const badge = document.getElementById('detailOffJenisBadge');
        const header = document.getElementById('detailOffcanvasHeader');
        const saran = document.getElementById('detailOffSaran');
        if (row[4] === 'SELISIH LEBIH') {
            badge.innerHTML = '<i class="bi bi-arrow-up-circle-fill"></i> UANG MESIN LEBIH';
            badge.className = 'badge rounded-pill shadow-sm mb-2 bg-success text-white';
            header.className = 'offcanvas-header text-white bg-success';
            saran.innerHTML = 'Sistem GL merekam transaksi terpotong, namun jurnal EJ mesin <b>GAGAL</b>. Pastikan saldo telah dikredit kembali ke nasabah.';
        } else {
            badge.innerHTML = '<i class="bi bi-arrow-down-circle-fill"></i> UANG MESIN HILANG';
            badge.className = 'badge rounded-pill shadow-sm mb-2 bg-danger text-white';
            header.className = 'offcanvas-header text-white bg-danger';
            saran.innerHTML = 'Mesin sukses mengeluarkan uang fisik, namun transaksi <b>TIDAK TERCATAT</b> di pembukuan GL. Lakukan pengecekan jurnal suspense / debet manual.';
        }
        const actions = document.getElementById('detailOffActions');
        if (actions) {
            actions.innerHTML = isBelum
                ? `<button type="button" class="btn btn-success rounded-pill fw-bold" onclick="bootstrap.Offcanvas.getInstance(document.getElementById('detailSelisihOffcanvas'))?.hide(); setTimeout(() => openResolveModal('${rowDataStr}'), 180);"><i class="bi bi-check2-circle me-1"></i> Selesaikan Kasus Ini</button>`
                : `<button type="button" class="btn btn-dark rounded-pill fw-bold" onclick="bootstrap.Offcanvas.getInstance(document.getElementById('detailSelisihOffcanvas'))?.hide(); setTimeout(() => generateBA('${rowDataStr}'), 180);"><i class="bi bi-printer me-1"></i> Cetak Berita Acara (B/A)</button>`;
        }
        bootstrap.Offcanvas.getOrCreateInstance(offEl).show();
        return;
    }
    new bootstrap.Modal(document.getElementById('detailSelisihModal')).show();
}

// ==========================================
// 6. ENGINE DATA MASTER 
// ==========================================
async function fetchDatabaseData(period = getActivePeriod()) {
    const tbody = document.getElementById('tableBodyDataMaster');
    if(tbody) tbody.innerHTML = renderSkeletonRows(7, 5);
    try {
        const result = await apiCall('getDatabase', null, period);
        if(result && result.success) { databaseData = result.data; renderUploadHistory(); renderDataMaster(); updateDataCompletenessBanner(); renderCalendar(); renderDashboard();}
    } catch (err) { console.error("fetchDatabaseData Error:", err); throw err; }
}

function renderDataMaster() {
    const fStart = document.getElementById('filterStart')?.value || ''; const fResi = (document.getElementById('filterResiDm')?.value || '').toLowerCase();
    const fAtm = (document.getElementById('filterAtmDm')?.value || '').toLowerCase(); const fNom = document.getElementById('filterNominalDm')?.value || '';

    const selisihKeys = new Set();
    (databaseData.selisih||[]).forEach(row => { selisihKeys.add(`${String(row[0]).substring(0,10)}_${String(row[1]).trim()}_${String(row[2]).trim()}`); });

    // --- TAMBAHKAN 4 BARIS INI UNTUK MENGHIDUPKAN WIDGET ---
    if (document.getElementById('dmTotalGL')) {
        document.getElementById('dmTotalGL').innerText = formatNum(databaseData.gl ? databaseData.gl.length : 0);
        document.getElementById('dmTotalEJ').innerText = formatNum(databaseData.ej ? databaseData.ej.length : 0);
        document.getElementById('dmTotalSelisih').innerText = formatNum(selisihKeys.size);
    }
    // ---------------------------------------------------------
    
    let combinedData = [];
    (databaseData.gl||[]).forEach(row => { combinedData.push({ sumber: 'GL', tanggal: String(row[1]).substring(0,10), atm: row[2], resi: row[3], nominal: row[4], ket: `${row[5]}`, isSelisih: selisihKeys.has(`${String(row[1]).substring(0,10)}_${String(row[2]).trim()}_${String(row[3]).trim()}`) }); });
    (databaseData.ej||[]).forEach(row => { combinedData.push({ sumber: 'EJ', tanggal: String(row[1]).substring(0,10), atm: row[2], resi: row[3], nominal: row[4], ket: `Status: ${row[5]}`, isSelisih: selisihKeys.has(`${String(row[1]).substring(0,10)}_${String(row[2]).trim()}_${String(row[3]).trim()}`) }); });

    // Update hitungan Quick Filter Chips
    const chipVerifyCount = combinedData.filter(x => x.sumber === 'EJ' && /PERLU VERIFIKASI/i.test(String(x.ket || ''))).length;
    const chipSelisihCount = combinedData.filter(x => x.isSelisih).length;
    const chipAmanCount = combinedData.length - chipSelisihCount;
    const setChipCount = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = formatNum(val); };
    setChipCount('chipCountAll', combinedData.length);
    setChipCount('chipCountGL', (databaseData.gl || []).length);
    setChipCount('chipCountEJ', (databaseData.ej || []).length);
    setChipCount('chipCountVerify', chipVerifyCount);
    setChipCount('chipCountSelisih', chipSelisihCount);
    setChipCount('chipCountAman', chipAmanCount);

    const activeChip = window.__dmActiveChip || 'ALL';
    const activeDmFilters = [fStart, fResi, fAtm, fNom].filter(Boolean).length + (activeChip !== 'ALL' ? 1 : 0);
    const btnResetDm = document.getElementById('btnResetMasterFilter');
    const badgeDm = document.getElementById('badgeFilterMaster');
    if (btnResetDm) btnResetDm.classList.toggle('d-none', activeDmFilters === 0);
    if (badgeDm) { badgeDm.textContent = activeDmFilters; badgeDm.classList.toggle('d-none', activeDmFilters === 0); }

    let filteredData = combinedData.filter(item => {
        let match = true;
        if (activeChip === 'GL') match = match && item.sumber === 'GL';
        else if (activeChip === 'EJ') match = match && item.sumber === 'EJ';
        else if (activeChip === 'VERIFY') match = match && item.sumber === 'EJ' && /PERLU VERIFIKASI/i.test(String(item.ket || ''));
        else if (activeChip === 'SELISIH') match = match && item.isSelisih;
        else if (activeChip === 'AMAN') match = match && !item.isSelisih;
        if (fStart) match = match && (item.tanggal === fStart);
        if (fResi) match = match && String(item.resi).toLowerCase().includes(fResi);
        if (fAtm) match = match && String(item.atm).toLowerCase().includes(fAtm);
        if (fNom) match = match && String(item.nominal) === fNom;
        return match;
    });

    const sortState = window.__dmSort || { col: 'tanggal', dir: 'desc' };
    filteredData.sort((a, b) => {
        let cmp = 0;
        if (sortState.col === 'nominal') cmp = (Number(a.nominal) || 0) - (Number(b.nominal) || 0);
        else if (sortState.col === 'tanggal') cmp = new Date(a.tanggal) - new Date(b.tanggal);
        else cmp = String(a[sortState.col] || '').localeCompare(String(b[sortState.col] || ''), 'id', { numeric: true });
        return sortState.dir === 'asc' ? cmp : -cmp;
    });

    const pageData = filteredData.slice((pageState.master - 1) * PAGE_SIZE, pageState.master * PAGE_SIZE);
    const tbody = document.getElementById('tableBodyDataMaster');
    
    if (pageData.length === 0) tbody.innerHTML = `<tr><td colspan="7" class="text-center py-5 text-muted small"><i class="bi bi-emoji-frown d-block fs-4 mb-1"></i> Tidak ada data yang cocok.</td></tr>`;
    else tbody.innerHTML = pageData.map(item => {
        const pendingVerification = item.sumber === 'EJ' && /PERLU VERIFIKASI/i.test(String(item.ket || ''));
        const encodedItem = encodeURIComponent(JSON.stringify({tanggal:item.tanggal, atm:item.atm, resi:item.resi, nominal:item.nominal, sumber:item.sumber, ket:item.ket}));
        const action = pendingVerification
          ? `<button class="btn btn-sm btn-warning rounded-pill fw-bold" onclick="event.stopPropagation(); openTransactionVerification('${encodedItem}')"><i class="bi bi-clipboard-check"></i> Verifikasi</button>`
          : (item.sumber === 'EJ' && /TERVERIFIKASI/i.test(String(item.ket || '')) ? `<span class="badge bg-success-subtle text-success"><i class="bi bi-check-circle"></i> Terverifikasi</span>` : `<button class="btn btn-sm btn-outline-primary rounded-pill fw-bold" style="font-size:0.7rem" onclick="event.stopPropagation(); openTxCompareDrawer('${encodedItem}')"><i class="bi bi-layout-split"></i> Bandingkan</button>`);
        const safeResiCopy = String(item.resi || '').replace(/'/g, "\'");
        return `<tr class="${item.isSelisih ? 'row-selisih' : 'row-aman'}" style="cursor:pointer;" onclick="openTxCompareDrawer('${encodedItem}')" title="Klik untuk membandingkan GL vs EJ secara berdampingan"><td data-label="Sumber">${item.sumber === 'GL' ? `<span class="badge bg-primary px-3 rounded-pill shadow-sm"><i class="bi bi-file-earmark-text"></i> GL</span>` : `<span class="badge bg-success px-3 rounded-pill shadow-sm"><i class="bi bi-receipt"></i> EJ</span>`}</td><td class="fw-medium text-secondary" data-label="Tanggal" style="font-size:0.75rem">${item.tanggal}</td><td class="fw-bold" data-label="ID Mesin">${item.atm}</td><td class="fw-bold" data-label="No. Resi"><span>${item.isSelisih ? `<i class="bi bi-exclamation-triangle-fill text-danger me-1"></i>` : ``}${item.resi}</span><button type="button" class="btn-copy-inline" onclick="event.stopPropagation(); copyQuickText('${safeResiCopy}', 'No. Resi')" title="Salin No. Resi"><i class="bi bi-clipboard"></i></button></td><td class="text-primary fw-bold tabular-nums" data-label="Nominal">${formatRp(item.nominal)}</td><td class="text-muted small text-truncate" data-label="Status" style="max-width:180px;" title="${String(item.ket).replace(/"/g,'&quot;')}">${item.ket}</td><td data-label="Tindakan">${action}</td></tr>`;
    }).join('');
    document.getElementById('paginationMaster').innerHTML = renderPagination(filteredData.length, pageState.master, PAGE_SIZE, 'master');
}


// Verifikasi manual untuk transaksi EJ yang hasil akhirnya belum diketahui.
async function openTransactionVerification(encodedItem) {
    let item;
    try { item = JSON.parse(decodeURIComponent(encodedItem)); } catch (e) { return PlayfulAlert.fire('Data tidak valid', 'Detail transaksi tidak dapat dibaca.', 'error'); }
    const keyMatch = row => String(row[1] || '').substring(0,10) === String(item.tanggal).substring(0,10) && String(row[2] || '').trim().toUpperCase() === String(item.atm || '').trim().toUpperCase() && String(row[3] || '').trim() === String(item.resi || '').trim();
    const glRow = (databaseData.gl || []).find(keyMatch);
    const ejRow = (databaseData.ej || []).find(keyMatch);
    const nominalGL = Math.max(0, Number(glRow ? glRow[4] : 0) || 0);
    const nominalEJ = Math.max(0, Number(ejRow ? ejRow[4] : item.nominal) || 0);
    const nominalAwal = Math.abs(nominalGL - nominalEJ);
    const result = await Swal.fire({
        title: 'Verifikasi Transaksi EJ',
        width: 680,
        html: `<div class="text-start">
          <div class="alert alert-warning small"><b>Tujuan:</b> pastikan apakah resi ini benar-benar menimbulkan selisih. Gangguan komunikasi saja bukan bukti pendebetan.</div>
          <div class="row g-2 mb-3"><div class="col-6"><div class="border rounded-3 p-3 h-100"><div class="small text-muted">Tanggal</div><b>${item.tanggal}</b></div></div><div class="col-6"><div class="border rounded-3 p-3 h-100"><div class="small text-muted">ATM / Resi</div><b>${item.atm} / ${item.resi}</b></div></div>
          <div class="col-6"><div class="border rounded-3 p-3"><div class="small text-muted">Nominal GL yang cocok</div><b class="text-primary">${formatRp(nominalGL)}</b></div></div><div class="col-6"><div class="border rounded-3 p-3"><div class="small text-muted">Nominal EJ</div><b class="text-success">${formatRp(nominalEJ)}</b></div></div></div>
          <label class="form-label fw-bold" for="verifySelisihType">Jika selisih terkonfirmasi, jenisnya</label><select id="verifySelisihType" class="form-select mb-2"><option value="SELISIH KURANG">Selisih Kurang</option><option value="SELISIH LEBIH">Selisih Lebih</option></select>
          <label class="form-label fw-bold" for="verifySelisihAmount">Nominal selisih (Rp)</label><input id="verifySelisihAmount" type="number" min="1" step="1" class="form-control mb-2" value="${nominalAwal || ''}" placeholder="Masukkan nominal selisih yang telah diverifikasi">
          <label class="form-label fw-bold" for="verifySelisihNote">Catatan verifikasi</label><textarea id="verifySelisihNote" class="form-control" rows="2" placeholder="Contoh: telah dicocokkan dengan mutasi rekening/host dan jurnal GL"></textarea>
          <div class="form-text mt-2">Pilih “Tidak Ada Selisih” hanya setelah bukti GL/host dan transaksi diperiksa. Jika ada selisih, kasus akan dimasukkan ke menu Analisa dengan status Belum.</div>
        </div>`,
        showCancelButton: true,
        showDenyButton: true,
        confirmButtonText: 'Tidak Ada Selisih',
        denyButtonText: 'Ada Selisih — Selesaikan',
        cancelButtonText: 'Nanti',
        confirmButtonColor: '#198754', denyButtonColor: '#dc3545', cancelButtonColor: '#6c757d',
        focusCancel: true,
        preConfirm: () => ({keputusan:'TIDAK_ADA_SELISIH', alasan: document.getElementById('verifySelisihNote')?.value || ''}),
        preDeny: () => {
          const nominal = Number(document.getElementById('verifySelisihAmount')?.value || 0);
          if (!(nominal > 0)) { Swal.showValidationMessage('Masukkan nominal selisih yang lebih besar dari nol.'); return false; }
          return {keputusan:'ADA_SELISIH', jenisSelisih:document.getElementById('verifySelisihType')?.value, nominalSelisih:nominal, alasan:document.getElementById('verifySelisihNote')?.value || ''};
        }
    });
    if (result.isDismissed) return;
    const decision = result.isDenied ? result.value : result.value;
    if (!decision) return;
    try {
      Swal.fire({title:'Menyimpan Verifikasi…', allowOutsideClick:false, didOpen:()=>Swal.showLoading()});
      const response = await apiCall('verifyTransaction', {
        tanggal:item.tanggal, atm:item.atm, resi:item.resi,
        nominalGL, nominalEJ, keputusan:decision.keputusan,
        jenisSelisih:decision.jenisSelisih || '', nominalSelisih:decision.nominalSelisih || 0,
        alasan:decision.alasan || ''
      });
      await refreshDatabaseAfterVerification();
      Swal.fire({icon:'success', title:'Verifikasi Tersimpan', text:response.data?.message || 'Status verifikasi telah disimpan.'});
      if (decision.keputusan === 'ADA_SELISIH') {
        // Muat ulang daftar analisa agar item baru bisa langsung diselesaikan dan dibuatkan BA.
        try { await fetchSelisihData(getActivePeriod()); } catch (e) { console.warn('Refresh daftar selisih:', e); }
      }
    } catch (err) {
      Swal.fire({icon:'error', title:'Verifikasi Gagal', text:err.message || String(err)});
    }
}

async function refreshDatabaseAfterVerification() {
    const result = await apiCall('getDatabase');
    if (result && result.success && result.data) {
      databaseData = result.data;
      renderDataMaster(); updateDataCompletenessBanner(); renderDashboard();
    }
}

// ==========================================
// INTERAKTIVITAS MENU OPNAME ATM
// ==========================================

// Fungsi memunculkan Insight Cerdas saat ATM diketik
function updateOpnameSmartInfo() {
    let atmInput = document.getElementById('opAtmId');
    let atm = atmInput.value.toUpperCase().replace(/\s/g, '');
    
    // Auto-format KTM (opsional)
    if (/^\d/.test(atm) && atm.length > 0) {
        atm = 'KTM' + atm;
        atmInput.value = atm;
    }

    let infoPanel = document.getElementById('opSmartInfoPanel');
    if(!atm || atm.length < 5) {
        infoPanel.classList.add('d-none');
        return;
    }

    // Cari selisih belum selesai untuk ATM ini di database globalSelisihData
    let pending = (globalSelisihData || []).filter(r => String(r[1]).toUpperCase() === atm && String(r[5]).toLowerCase() === 'belum');
    let totLebih = 0, totKurang = 0;
    
    pending.forEach(r => {
        if(r[4] === 'SELISIH LEBIH') totLebih += parseFloat(r[3]);
        else totKurang += parseFloat(r[3]);
    });

    let contentHtml = '';
    if(totLebih === 0 && totKurang === 0) {
        infoPanel.className = "card bg-success-subtle border-0 rounded-4 shadow-sm bouncy-hover transition-all";
        contentHtml = `
            <div class="text-success fw-bold d-flex align-items-center mb-1"><i class="bi bi-shield-check fs-5 me-2"></i> Mesin Bersih!</div>
            <p class="text-muted small mb-0" style="font-size:0.75rem; line-height:1.2;">Bagus! Saat ini tidak ada catatan selisih sistem yang menggantung pada mesin <b>${atm}</b> di bulan ini.</p>
        `;
    } else {
        infoPanel.className = "card bg-danger-subtle border-0 rounded-4 shadow-sm bouncy-hover transition-all";
        contentHtml = `
            <div class="text-danger fw-bold d-flex align-items-center mb-2 pb-2 border-bottom border-danger-subtle"><i class="bi bi-exclamation-triangle-fill fs-5 me-2"></i> Ada Kasus Menggantung!</div>
            <div class="d-flex justify-content-between align-items-center mb-1">
                <span class="small text-muted fw-bold" style="font-size:0.7rem">POTENSI UANG SISA (LEBIH)</span>
                <span class="text-success fw-black">${formatRp(totLebih)}</span>
            </div>
            <div class="d-flex justify-content-between align-items-center">
                <span class="small text-muted fw-bold" style="font-size:0.7rem">POTENSI UANG HILANG (KURANG)</span>
                <span class="text-danger fw-black">${formatRp(totKurang)}</span>
            </div>
        `;
    }
    
    document.getElementById('opSmartContent').innerHTML = contentHtml;
    infoPanel.classList.remove('d-none');
}


async function fetchOpnameHistory() {
    document.getElementById('tableBodyOpname').innerHTML = renderSkeletonRows(5, 4);
    try {
        const result = await apiCall('getOpname');
        if(result && result.success) { globalOpnameData = result.data; renderOpnameTable(); renderDashboard(); }
    } catch (err) { console.error(err); }
}

// ==========================================
// RENDER TABEL RIWAYAT OPNAME FISIK (INTERAKTIF)
// ==========================================
function renderOpnameTable() {
    const tbody = document.getElementById('tableBodyOpname');
    if(!tbody) return;

    let raw = globalOpnameData || [];
    const term = document.getElementById('filterAtmOp') ? document.getElementById('filterAtmOp').value.toLowerCase() : '';
    const tgl = document.getElementById('filterTglOp') ? document.getElementById('filterTglOp').value : '';
    const sortOrder = document.getElementById('sortWaktuOp') ? document.getElementById('sortWaktuOp').value : 'desc';
    const activeOpFilters = [term, tgl].filter(Boolean).length;
    const btnResetOp = document.getElementById('btnResetOpnameFilter');
    const badgeOp = document.getElementById('badgeFilterOpname');
    if (btnResetOp) btnResetOp.classList.toggle('d-none', activeOpFilters === 0);
    if (badgeOp) { badgeOp.textContent = activeOpFilters; badgeOp.classList.toggle('d-none', activeOpFilters === 0); }

    // 1. Filter Data
    let filtered = raw.filter(r => {
        let match = true;
        if (term) match = match && String(r[2]).toLowerCase().includes(term);
        if (tgl) match = match && String(r[1]).substring(0, 10) === tgl;
        return match;
    });

    // 2. Sorting Data berdasarkan Waktu Spesifik (Jam & Menit)
    filtered.sort((a, b) => {
        let dateA = new Date(String(a[1]).replace(' ', 'T'));
        let dateB = new Date(String(b[1]).replace(' ', 'T'));
        return sortOrder === 'desc' ? dateB - dateA : dateA - dateB;
    });

    // 3. Paginate Data
    const pageData = filtered.slice((pageState.opname - 1) * PAGE_SIZE, pageState.opname * PAGE_SIZE);
    
    // Tampilan Kosong (Empty State)
    if (pageData.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" class="text-center py-5 text-muted"><i class="bi bi-inbox fs-1 d-block mb-2 text-secondary opacity-25"></i> <span class="fw-bold">Tidak ada Berita Acara</span><br><small>Riwayat opname fisik kosong atau tidak sesuai pencarian.</small></td></tr>`;
        document.getElementById('paginationOpname').innerHTML = '';
        return;
    }

    // 4. Render Baris Interaktif
    tbody.innerHTML = pageData.map((r, index) => {
        let id = r[0];
        let waktu = String(r[1]).substring(0, 16).replace('T', ' Pukul '); // Mempercantik format tanggal
        let atm = String(r[2]).trim().toUpperCase();
        let selisih = parseFloat(r[7]) || 0;
        
        let badgeFisik = selisih === 0 
            ? `<span class="badge bg-secondary-subtle text-secondary border border-secondary-subtle rounded-pill px-3 shadow-sm py-2">BALANCE</span>` 
            : (selisih > 0 
                ? `<span class="badge bg-success rounded-pill px-3 shadow-sm py-2"><i class="bi bi-arrow-up-circle me-1"></i> LEBIH ${formatRp(selisih)}</span>` 
                : `<span class="badge bg-danger rounded-pill px-3 shadow-sm py-2"><i class="bi bi-arrow-down-circle me-1"></i> KURANG ${formatRp(Math.abs(selisih))}</span>`);

        let statusAI = selisih === 0 
            ? `<span class="text-muted small fw-bold"><i class="bi bi-check2-circle text-success fs-5 align-middle"></i> Tuntas</span>` 
            : `<span class="small fw-bold text-warning"><i class="bi bi-hourglass-split"></i> Sisa: ${formatRp(Math.abs(selisih))}</span>`;

        const rawStr = encodeURIComponent(JSON.stringify(r));
        
        // Kalkulasi delay untuk efek domino animasi saat baris muncul
        let animDelay = (index * 0.05).toFixed(2);

        return `
            <tr class="align-middle fade-in table-clickable" style="animation-delay: ${animDelay}s; cursor: pointer;">
                <td class="fw-bold text-dark ps-3 tabular-nums" data-label="Waktu" style="font-size:0.85rem"><i class="bi bi-clock-history text-muted me-1"></i> ${waktu}</td>
                <td data-label="Mesin"><span class="badge bg-light text-primary border border-primary-subtle rounded-pill shadow-sm px-3 py-2"><i class="bi bi-hdd-rack me-1"></i> ${atm}</span></td>
                <td data-label="Hasil Fisik">${badgeFisik}</td>
                <td data-label="Status">${statusAI}</td>
                <td class="text-center pe-3" data-label="Aksi">
                    <div class="d-flex justify-content-center gap-2">
                        <button class="btn btn-sm btn-primary rounded-pill fw-bold shadow-sm bouncy-hover px-3" onclick="event.stopPropagation(); editOpname('${rawStr}')" title="Edit Data"><i class="bi bi-pencil-square"></i></button>
                        <button class="btn btn-sm btn-dark rounded-pill fw-bold shadow-sm bouncy-hover px-3" onclick="event.stopPropagation(); printRiwayatBAOpname('${rawStr}')" title="Cetak Berita Acara"><i class="bi bi-printer-fill"></i></button>
                        <button class="btn btn-sm btn-outline-danger rounded-pill fw-bold shadow-sm bouncy-hover px-2" onclick="event.stopPropagation(); deleteOpname('${id}')" title="Hapus Data"><i class="bi bi-trash-fill"></i></button>
                    </div>
                </td>
            </tr>
        `;
    }).join('');

    document.getElementById('paginationOpname').innerHTML = renderPagination(filtered.length, pageState.opname, PAGE_SIZE, 'opname');
}

// ==========================================
// FUNGSI EDIT OPNAME (MENGISI FORM OTOMATIS)
// ==========================================
function editOpname(rawStr) {
    const row = JSON.parse(decodeURIComponent(rawStr));
    
    // Set ID tersembunyi agar sistem tahu ini adalah update, bukan data baru
    document.getElementById('opEditId').value = row[0];
    
    // Format tanggal ke input HTML (YYYY-MM-DDTHH:mm)
    let rawWaktu = String(row[1]);
    if (rawWaktu.includes(' ')) rawWaktu = rawWaktu.replace(' ', 'T').substring(0, 16);
    document.getElementById('opWaktu').value = rawWaktu;
    
    document.getElementById('opAtmId').value = row[2];
    document.getElementById('opSysSebelum').value = formatRupiahDigits(row[3] || 0);
    document.getElementById('opSysTambah').value = formatRupiahDigits(row[4] || 0);
    document.getElementById('opFisik').value = formatRupiahDigits(row[6] || 0);
    
    // Picu kalkulator visual dan Smart AI
    calcOpname();
    if(typeof updateOpnameSmartInfo === 'function') updateOpnameSmartInfo();
    
    // Gulir halus ke atas dan Pindah ke Tab Form secara otomatis
    window.scrollTo({ top: 0, behavior: 'smooth' });
    document.getElementById('tab-op-form').click();
    
    PlayfulAlert.fire({
        title: 'Mode Edit Aktif',
        text: 'Data telah dimuat ke Kalkulator. Silakan ubah angka fisik atau waktu, lalu tekan Simpan.',
        icon: 'info',
        timer: 3000,
        showConfirmButton: false
    });
}

async function deleteOpname(id) {
    const confirm = await PlayfulAlert.fire({ title: 'Hapus BA?', text: "Data tidak bisa dikembalikan.", icon: 'warning', showCancelButton: true, confirmButtonText: 'Hapus!', cancelButtonText: 'Batal'});
    if(!confirm.isConfirmed) return;
    PlayfulAlert.fire({ title: 'Menghapus...', allowOutsideClick: false }); PlayfulAlert.showLoading();
    try {
        const result = await apiCall('deleteOpname', id);
        if(result && result.success) { PlayfulAlert.fire('Dihapus', 'Riwayat berhasil dibuang.', 'success'); fetchOpnameHistory(); }
    } catch (err) { PlayfulAlert.fire('Error', err.toString(), 'error'); }
}

async function saveOpnameData() {
    let atmInput = document.getElementById('opAtmId').value;
    let waktuInput = document.getElementById('opWaktu').value;
    let fisikVal = parseRupiahInput(document.getElementById('opFisik').value);
    let fisikInput = document.getElementById('opFisik').value.trim();
    
    if(!atmInput || !waktuInput || !fisikInput) {
        return PlayfulAlert.fire('Isian Kurang', 'Pastikan ID ATM, Waktu, dan Saldo Fisik terisi.', 'warning');
    }

    // [PENINGKATAN]: Potret (Snapshot) nama petugas yang aktif SAAT INI untuk dikunci permanen
    let petugasSnapshot = JSON.stringify({
        pimpinan: globalConfig.cfgPimpinan || 'ENDY PRATAMA',
        admin: globalConfig.cfgAdmin || 'FISTRI ARIANDINI',
        teller: globalConfig['cfgTeller_' + atmInput.toUpperCase()] || 'SUCI AINUL FITRI',
        security: document.getElementById('opSecurityName') ? document.getElementById('opSecurityName').value.trim() : (globalConfig.cfgSecurity || 'DADAN')
    });

    // Masukkan potret tersebut ke dalam Payload
    let payload = { 
        id: document.getElementById('opEditId').value, 
        atm: atmInput, 
        waktu: waktuInput, 
        sysSebelum: parseRupiahInput(document.getElementById('opSysSebelum').value), 
        sysTambah: parseRupiahInput(document.getElementById('opSysTambah').value), 
        fisik: fisikVal,
        petugas: petugasSnapshot // <--- Dikirimkan ke backend untuk mengisi kolom ke-9
    };
    
    PlayfulAlert.fire({ title: 'Menyimpan...', allowOutsideClick: false }); PlayfulAlert.showLoading();
    try {
        const result = await apiCall('uploadOpname', payload);
        if(result && result.success) { 
            PlayfulAlert.fire('Berhasil!', 'Data Opname sukses tersimpan.', 'success'); 
            
            // Bersihkan Form
            document.getElementById('opEditId').value = ''; 
            document.getElementById('opSysSebelum').value = ''; 
            document.getElementById('opSysTambah').value = ''; 
            document.getElementById('opFisik').value = ''; 
            
            calcOpname(); 
            fetchSelisihData(); // Akan otomatis me-refresh tabel dan dasbor
        } 
        else { 
            PlayfulAlert.fire('Gagal', result ? result.message : 'Koneksi gagal', 'error'); 
        }
    } catch (err) { 
        PlayfulAlert.fire('Error', err.toString(), 'error'); 
    }
}

// ==========================================
// 8. ASISTEN REKOMENDASI UPLOAD
// ==========================================
// ==========================================
// 8. ASISTEN REKOMENDASI UPLOAD
// ==========================================
function updateDataCompletenessBanner() {
    if (!databaseData || (!databaseData.gl && !databaseData.ej)) return;

    let glMap = new Map(); 
    (databaseData.gl || []).forEach(r => { 
        let atm = String(r[2]).trim().toUpperCase();
        // FILTER: Mengabaikan baris kosong, header 'ATM', dan data 'UNKNOWN'
        if (atm && atm !== 'ATM' && atm !== 'UNKNOWN') {
            let d = new Date(String(r[1]).substring(0,10) + "T00:00:00").getTime();
            if (!isNaN(d)) {
                if (!glMap.has(atm) || d > glMap.get(atm)) glMap.set(atm, d);
            }
        }
    });
    
    let ejMap = new Map(); 
    (databaseData.ej || []).forEach(r => { 
        let atm = String(r[2]).trim().toUpperCase();
        // FILTER: Mengabaikan baris kosong, header 'ATM', dan data 'UNKNOWN'
        if (atm && atm !== 'ATM' && atm !== 'UNKNOWN') {
            let d = new Date(String(r[1]).substring(0,10) + "T00:00:00").getTime();
            if (!isNaN(d)) {
                if (!ejMap.has(atm) || d > ejMap.get(atm)) ejMap.set(atm, d);
            }
        }
    });

    let missingEJ = [], missingGL = [], laggingEJ = [], laggingGL = [];

    // Evaluasi Ketertinggalan Data EJ
    for (let [atm, glDate] of glMap.entries()) {
        if (!ejMap.has(atm)) { 
            missingEJ.push(atm); 
        } else { 
            let ejDate = ejMap.get(atm); 
            let diffDays = Math.round((glDate - ejDate) / (1000*60*60*24)); 
            if (diffDays > 1) laggingEJ.push(`${atm} (Tertinggal ${diffDays} Hari)`); 
        }
    }

    // Evaluasi Ketertinggalan Data GL
    for (let [atm, ejDate] of ejMap.entries()) {
        if (!glMap.has(atm)) { 
            missingGL.push(atm); 
        } else { 
            let glDate = glMap.get(atm); 
            let diffDays = Math.round((ejDate - glDate) / (1000*60*60*24)); 
            if (diffDays > 1) laggingGL.push(`${atm} (Tertinggal ${diffDays} Hari)`); 
        }
    }

    let bannerHtml = '';
    if (missingEJ.length > 0 || missingGL.length > 0 || laggingEJ.length > 0 || laggingGL.length > 0) {
        bannerHtml = `
            <div class="alert bg-warning-subtle border-0 text-dark py-3 px-4 rounded-4 shadow-sm mb-3 bouncy-hover">
                <div class="d-flex align-items-center mb-2">
                    <i class="bi bi-lightbulb-fill text-warning fs-5 me-2 pulse-animation"></i>
                    <h6 class="fw-bold text-dark mb-0">Rekomendasi Pemutakhiran Data</h6>
                </div>
                <p class="mb-2 small">Sistem mendeteksi adanya celah kelengkapan data operasional pada periode ini. Agar hasil pencocokan (rekonsiliasi) AI berjalan presisi 100%, mohon lengkapi arsip berikut:</p>
                <ul class="mb-0 small fw-bold text-danger">`;
                
        if (missingEJ.length > 0) bannerHtml += `<li>Data <span class="badge bg-success rounded-pill px-2">EJ</span> Belum Tersedia untuk mesin: <span class="text-dark fw-black">${missingEJ.join(', ')}</span></li>`;
        if (missingGL.length > 0) bannerHtml += `<li class="mt-1">Data <span class="badge bg-primary rounded-pill px-2">GL</span> Belum Tersedia untuk mesin: <span class="text-dark fw-black">${missingGL.join(', ')}</span></li>`;
        if (laggingEJ.length > 0) bannerHtml += `<li class="mt-1">Data <span class="badge bg-success rounded-pill px-2">EJ</span> Perlu Diperbarui untuk mesin: <span class="text-dark fw-medium">${laggingEJ.join(', ')}</span></li>`;
        if (laggingGL.length > 0) bannerHtml += `<li class="mt-1">Data <span class="badge bg-primary rounded-pill px-2">GL</span> Perlu Diperbarui untuk mesin: <span class="text-dark fw-medium">${laggingGL.join(', ')}</span></li>`;
        
        bannerHtml += `</ul></div>`;
    }
    
    document.querySelectorAll('.data-completeness-banner').forEach(el => el.innerHTML = bannerHtml);
}

// ==========================================
// 9. ENGINE BUKU BESAR (LAPORAN REKENING GANTUNG)
// ==========================================
superApp.bukaLaporanModal = async function() {
    PlayfulAlert.fire({ title: 'Menyusun Buku Besar...', text: 'Menggabungkan seluruh riwayat selisih dari awal tahun...', allowOutsideClick: false });
    PlayfulAlert.showLoading();
    
    try {
        const result = await apiCall('getLaporan');
        if(!result || !result.success) throw new Error(result ? result.message : "Gagal memuat laporan");
        
        let rawData = result.data;
        let ledger = [];
        
        rawData.forEach(r => {
            let tglTrx = String(r[0]).substring(0,10);
            let atm = r[1].replace('KTM', ''); 
            let resi = r[2]; let nom = parseFloat(r[3]) || 0; let jenis = r[4]; let status = String(r[5]).toLowerCase();
            let ket = r[6] || ''; let tglSelesai = r[7] ? String(r[7]).substring(0,10) : tglTrx; let isResolved = status !== 'belum';

            if (jenis === 'SELISIH LEBIH') {
                let ketKredit = isResolved ? `Selesai/ON US, EJ & GL Klop, Menunggu Pengaduan Nasabah (${formatNum(nom)})` : `EJ & GL Klop, Menunggu Pengaduan Nasabah`;
                ledger.push({ dateObj: new Date(tglTrx), resi: resi, atm: atm, debet: 0, kredit: nom, ket: ketKredit, isRes: false, statusAkhir: status });
                if (isResolved) ledger.push({ dateObj: new Date(tglSelesai), resi: resi, atm: atm, debet: nom, kredit: 0, ket: `PENY. ON US (${formatDateIndo(new Date(tglTrx))})`, isRes: true, statusAkhir: status });
            } else if (jenis === 'SELISIH KURANG') {
                let ketDebet = isResolved ? `KANTOR PUSAT SALAH DEBET (EJ GAGAL & GL TDK TERCATAT) (${formatNum(nom)})` : `KANTOR PUSAT SALAH DEBET (EJ GAGAL & GL TDK TERCATAT)`;
                ledger.push({ dateObj: new Date(tglTrx), resi: resi, atm: atm, debet: nom, kredit: 0, ket: ketDebet, isRes: false, statusAkhir: status });
                if (isResolved) ledger.push({ dateObj: new Date(tglSelesai), resi: resi, atm: atm, debet: 0, kredit: nom, ket: `KOREKSI PUSAT - ${ket}`, isRes: true, statusAkhir: status });
            }
        });

        ledger.sort((a,b) => a.dateObj - b.dateObj);
        
        let tbodyHtml = ''; let saldo = 0; let totalUnresolved = 0;
        ledger.forEach((item, index) => {
            saldo += (item.kredit - item.debet); 
            let unresHtml = '';
            if (!item.isRes && item.statusAkhir === 'belum') { let amt = item.kredit > 0 ? item.kredit : item.debet; unresHtml = formatNum(amt); totalUnresolved += amt; }
            tbodyHtml += `<tr><td class="text-center">${index + 1}</td><td>${formatDateIndo(item.dateObj)}</td><td class="text-center">${item.resi}</td><td class="text-center">${item.atm}</td><td class="text-end text-success">${item.kredit > 0 ? formatNum(item.kredit) : ''}</td><td class="text-end text-danger">${item.debet > 0 ? formatNum(item.debet) : ''}</td><td class="text-end fw-bold">${formatNum(saldo)}</td><td>${item.ket}</td><td class="text-end text-danger">${unresHtml}</td><td></td></tr>`;
        });
        
        tbodyHtml += `<tr class="fw-bold bg-light"><td colspan="6" class="text-end pe-3">TOTAL KESELURUHAN</td><td class="text-end">${formatNum(saldo)}</td><td></td><td class="text-end text-danger">${formatNum(totalUnresolved)}</td><td></td></tr>`;
        document.getElementById('lap_tbody').innerHTML = tbodyHtml;
        
        let namaCabang = globalConfig.cfgCabang || 'Kantor Cabang Pembantu Babulu'; let kota = namaCabang.replace('Kantor Cabang Pembantu', '').replace('Cabang', '').trim();
        let dateSelect = document.getElementById('globalPeriod').value; let year = dateSelect.split('-')[0]; let monthIdx = parseInt(dateSelect.split('-')[1]) - 1;
        const bulanArr = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
        
        document.getElementById('lap_periode').innerText = `${bulanArr[monthIdx]} ${year}`;
        document.getElementById('lap_judul_atas').innerText = `LAPORAN SELISIH ATM ${namaCabang.toUpperCase()}`;
        document.getElementById('lap_kota').innerText = kota;
        document.getElementById('lap_tgl_cetak').innerText = `${bulanArr[new Date().getMonth()]} ${new Date().getFullYear()}`;
        document.getElementById('lap_cabang_bawah').innerText = namaCabang;
        document.getElementById('lap_pimpinan').innerText = globalConfig.cfgPimpinan || 'ENDY PRATAMA';

        PlayfulAlert.close();
        new bootstrap.Modal(document.getElementById('laporanModal')).show();
    } catch (err) { PlayfulAlert.fire('Error', err.toString(), 'error'); }
};

// ==========================================
// 10. ENGINE KALENDER REKONSILIASI CERDAS
// ==========================================
function renderCalendar() {
    const grid = document.getElementById('calendarGrid');
    const label = document.getElementById('calendarMonthLabel');
    if (!grid) return;

    const period = getActivePeriod(); // cth: "082026"
    const year = parseInt(period.substring(2,6));
    const month = parseInt(period.substring(0,2)) - 1; 

    const bulanArr = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
    if (label) label.innerText = `${bulanArr[month]} ${year}`;

    // Cari tahu jumlah hari dan hari pertama di bulan ini
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const firstDay = new Date(year, month, 1).getDay(); // 0 = Minggu

    // Siapkan wadah memori per tanggal
    let dayData = {};
    for(let i=1; i<=daysInMonth; i++) dayData[i] = { gl: 0, ej: 0, selisihBelum: 0, selisihSelesai: 0, nominalBelum: 0 };

    // 1. Ekstrak Tanggal dari GL
    (databaseData.gl || []).forEach(r => {
        let d = new Date(String(r[1]).substring(0,10));
        if(d.getMonth() === month && d.getFullYear() === year) dayData[d.getDate()].gl++;
    });
    // 2. Ekstrak Tanggal dari EJ
    (databaseData.ej || []).forEach(r => {
        let d = new Date(String(r[1]).substring(0,10));
        if(d.getMonth() === month && d.getFullYear() === year) dayData[d.getDate()].ej++;
    });
    // 3. Ekstrak Tanggal dari Data Selisih
    (globalSelisihData || []).forEach(r => {
        let d = new Date(String(r[0]).substring(0,10));
        if(d.getMonth() === month && d.getFullYear() === year) {
            if (String(r[5]).toLowerCase() === 'belum') { dayData[d.getDate()].selisihBelum++; dayData[d.getDate()].nominalBelum += Math.abs(parseFloat(r[3]) || 0); }
            else dayData[d.getDate()].selisihSelesai++;
        }
    });

    const hariHeader = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];
    let html = '';
    
    // Render Judul Hari
    hariHeader.forEach(h => html += `<div class="calendar-day-header">${h}</div>`);
    
    // Render Kotak Kosong Sebelum Tanggal 1
    for(let i=0; i<firstDay; i++) {
        html += `<div class="calendar-cell border-0 bg-transparent"></div>`;
    }
    
    // Render Isi Tanggal
    for(let i=1; i<=daysInMonth; i++) {
        let d = dayData[i];
        let hasData = d.gl > 0 || d.ej > 0 || d.selisihBelum > 0 || d.selisihSelesai > 0;
        let contentHtml = '';
        
        if (hasData) {
            let glBadge = d.gl > 0 ? `<div class="cal-indicator cal-gl"><span>GL</span><span><i class="bi bi-check-lg"></i></span></div>` : '';
            let ejBadge = d.ej > 0 ? `<div class="cal-indicator cal-ej"><span>EJ</span><span><i class="bi bi-check-lg"></i></span></div>` : '';
            let selisihBadge = '';
            
            if (d.selisihBelum > 0) {
                // Efek Merah Berkedip Jika Ada Selisih Menggantung!
                selisihBadge = `<div class="cal-indicator cal-selisih-bad"><span>Gantung</span><span>${d.selisihBelum}</span></div>`;
            } else if (d.selisihSelesai > 0) {
                selisihBadge = `<div class="cal-indicator cal-selisih-good"><span>Selesai</span><span><i class="bi bi-shield-check"></i></span></div>`;
            }

            let nomPill = d.nominalBelum > 0 ? `<div class="cal-nominal-pill">${formatRp(d.nominalBelum)}</div>` : '';
            contentHtml = `${glBadge}${ejBadge}${selisihBadge}${nomPill}`;
        }

        let cls = hasData ? 'calendar-cell active' : 'calendar-cell';
        let tglFormatKlik = `${year}-${String(month+1).padStart(2,'0')}-${String(i).padStart(2,'0')}`;
        let tooltipText = hasData ? `${tglFormatKlik} | GL: ${d.gl}, EJ: ${d.ej}, Gantung: ${d.selisihBelum}${d.nominalBelum > 0 ? ' (' + formatRp(d.nominalBelum) + ')' : ''}, Selesai: ${d.selisihSelesai} — Klik untuk buka Database Master` : '';
        let clickAttr = hasData ? `onclick="changePage('master', 1); document.getElementById('filterStart').value = '${tglFormatKlik}'; renderDataMaster(); showPage('datamaster');"` : '';

        html += `
            <div class="${cls}" ${clickAttr} title="${tooltipText}">
                <div class="cal-date">${i}</div>
                ${contentHtml}
            </div>
        `;
    }
    
    grid.innerHTML = html;
}

// ==========================================
// 11. ENGINE ARSIP & REKAM JEJAK UNIVERSAL
// ==========================================
let universalDataCache = { selisih: [], opname: [] };

superApp.fetchUniversalData = async function() {
    document.getElementById('arsipTbody').innerHTML = renderSkeletonRows(6, 5);
    try {
        const result = await apiCall('getUniversal');
        if(result && result.success) {
            universalDataCache = result.data;
            // Urutkan dari yang terbaru
            universalDataCache.selisih.sort((a,b) => new Date(b[0]) - new Date(a[0]));
            superApp.renderArsip();
        }
    } catch (e) { PlayfulAlert.fire('Error', 'Gagal memuat arsip universal.', 'error'); }
};

superApp.renderArsip = function() {
    let raw = universalDataCache.selisih;
    const term = document.getElementById('arsipCari').value.toLowerCase();
    const stat = document.getElementById('arsipStatus').value;
    const tgl = document.getElementById('arsipTgl').value;
    const activeArsipFilters = [term, stat, tgl].filter(Boolean).length;
    const btnResetAr = document.getElementById('btnResetArsipFilter');
    const badgeAr = document.getElementById('badgeFilterArsip');
    if (btnResetAr) btnResetAr.classList.toggle('d-none', activeArsipFilters === 0);
    if (badgeAr) { badgeAr.textContent = activeArsipFilters; badgeAr.classList.toggle('d-none', activeArsipFilters === 0); }

    // 1. Hitung Live Metrics untuk Widget Raksasa
    let totSemua = 0, totSelesai = 0, totBelum = 0;
    raw.forEach(r => {
        totSemua++;
        if (String(r[5]).toLowerCase() !== 'belum') totSelesai++;
        else totBelum++;
    });
    
    // Tembakkan angka ke HTML
    if(document.getElementById('arsipTotSemua')) {
        document.getElementById('arsipTotSemua').innerText = formatNum(totSemua);
        document.getElementById('arsipTotSelesai').innerText = formatNum(totSelesai);
        document.getElementById('arsipTotBelum').innerText = formatNum(totBelum);
    }

    // 2. Eksekusi Filter Pencarian
    let filtered = raw.filter(r => {
        let match = true;
        if(term) match = match && (String(r[1]).toLowerCase().includes(term) || String(r[2]).toLowerCase().includes(term));
        if(tgl) match = match && (String(r[0]).substring(0,10) === tgl);
        if(stat) {
            let isSelesai = String(r[5]).toLowerCase() !== 'belum';
            if(stat === 'selesai' && !isSelesai) match = false;
            if(stat === 'belum' && isSelesai) match = false;
        }
        return match;
    });

    const pageData = filtered.slice((pageState.arsipPage - 1) * PAGE_SIZE, pageState.arsipPage * PAGE_SIZE);
    const tbody = document.getElementById('arsipTbody');
    
    if(pageData.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" class="text-center py-5 text-muted"><i class="bi bi-inbox fs-3 d-block mb-1"></i> Arsip kosong / Tidak ditemukan.</td></tr>`;
        document.getElementById('arsipPagination').innerHTML = '';
        return;
    }

    tbody.innerHTML = pageData.map(r => {
        const isSelesai = String(r[5]).toLowerCase() !== 'belum';
        const badgeColor = r[4].includes('LEBIH') ? 'bg-success' : 'bg-danger';
        const statusBadge = isSelesai ? `<span class="badge bg-success-subtle text-success border border-success-subtle rounded-pill px-3 py-1"><i class="bi bi-check-all"></i> Selesai Ditutup</span>` : `<span class="badge bg-warning-subtle text-danger border border-warning-subtle rounded-pill px-3 py-1" style="animation: pulse-red 2s infinite;"><i class="bi bi-hourglass-split"></i> Menggantung</span>`;
        const rawStr = encodeURIComponent(JSON.stringify(r));
        return `
            <tr>
                <td class="fw-medium text-secondary ps-3" data-label="Tanggal" style="font-size:0.8rem">${String(r[0]).substring(0,10)}</td>
                <td data-label="Mesin"><span class="badge bg-secondary rounded-pill shadow-sm">${r[1]}</span></td>
                <td class="fw-bold text-dark" data-label="No. Resi"><span>${r[2]}</span><button type="button" class="btn-copy-inline" onclick="event.stopPropagation(); copyQuickText('${String(r[2] || '').replace(/'/g, "\'")}', 'No. Resi')" title="Salin No. Resi"><i class="bi bi-clipboard"></i></button></td>
                <td data-label="Nominal"><span class="badge ${badgeColor} rounded-pill shadow-sm px-3 py-1" style="font-size: 0.75rem;">${formatRp(r[3])}</span></td>
                <td data-label="Status">${statusBadge}</td>
                <td class="text-center pe-3" data-label="Audit Trail"><button class="btn btn-sm btn-dark rounded-pill fw-bold shadow-sm bouncy-hover" onclick="superApp.bukaJejak('${rawStr}')"><i class="bi bi-diagram-3-fill text-warning me-1"></i> Telusuri Jejak</button></td>
            </tr>
        `;
    }).join('');

    document.getElementById('arsipPagination').innerHTML = renderPagination(filtered.length, pageState.arsipPage, PAGE_SIZE, 'arsipPage');
};

superApp.bukaJejak = function(rawStr) {
    const row = JSON.parse(decodeURIComponent(rawStr));
    const tglTrx = String(row[0]).substring(0,10);
    const atm = String(row[1]).trim();
    const resi = String(row[2]);
    const nominal = parseFloat(row[3]);
    const jenis = row[4];
    const isSelesai = String(row[5]).toLowerCase() !== 'belum';
    const ketRaw = row[6] || '';
    const tglAnalisa = row[7] || tglTrx;

    // Header Setup
    document.getElementById('jejakSub').innerHTML = `<i class="bi bi-cpu-fill text-primary"></i> ${atm} &bull; REF: ${resi}`;
    document.getElementById('jejakTgl').innerText = `Trx: ${tglTrx}`;

    // Pecah Keterangan & JSON (Jika Ada)
    let reasonText = ketRaw;
    let detailJSON = {};
    if (ketRaw.includes('|||')) {
        let parts = ketRaw.split('|||');
        reasonText = parts[0].trim();
        try { detailJSON = JSON.parse(parts[1].trim()); } catch(e){}
    } else if (!isSelesai && ketRaw === '') {
        reasonText = 'Sistem mendeteksi selisih pada pencocokan GL dan EJ. Menunggu tindak lanjut user.';
    }

    let html = '';
    const isLebih = jenis.includes('LEBIH');

    // ==========================================
    // NODE 1: DETEKSI INSIDEN (SYSTEM CORE)
    // ==========================================
    html += `
        <div class="timeline-node ${isLebih ? 'success' : 'danger'} fade-in" style="animation-delay: 0.1s;">
            <div class="timeline-card border-${isLebih ? 'success' : 'danger'}-subtle">
                <div class="d-flex justify-content-between align-items-center mb-3">
                    <span class="badge bg-${isLebih ? 'success' : 'danger'} rounded-pill"><i class="bi bi-1-circle-fill"></i> Deteksi Anomali Sistem</span>
                    <small class="text-muted fw-bold tabular-nums"><i class="bi bi-clock-history"></i> ${String(tglAnalisa).substring(0,10)}</small>
                </div>
                <div class="d-flex align-items-center gap-3">
                    <div class="p-3 bg-light rounded-4 text-center border">
                        <span class="d-block small text-muted fw-bold mb-1">NOMINAL</span>
                        <span class="tabular-nums fw-black text-${isLebih ? 'success' : 'danger'}" style="font-size: 1.1rem;">${formatRp(nominal)}</span>
                    </div>
                    <div>
                        <h6 class="fw-bold mb-1">${jenis}</h6>
                        <p class="mb-0 text-secondary small" style="line-height:1.4;">Berdasarkan hasil pembacaan Electronic Journal (EJ) dan mutasi GL, sistem menangkap ketidaksesuaian saldo pada mesin <b class="text-dark">${atm}</b> dengan nomor referensi <b class="text-dark">${resi}</b>.</p>
                    </div>
                </div>
            </div>
        </div>
    `;

    // ==========================================
    // NODE 2: PENCOCOKAN OPNAME FISIK
    // ==========================================
    let tglBAselesai = null;
    let matchBA = ketRaw.match(/tanggal (\d{4}-\d{2}-\d{2})/);
    if(matchBA) tglBAselesai = matchBA[1];

    let matchedOpname = null;
    if(tglBAselesai) {
        matchedOpname = universalDataCache.opname.find(o => String(o[1]).substring(0,10) === tglBAselesai && String(o[2]).trim() === atm);
    } else {
        let dTrx = new Date(tglTrx + "T00:00:00");
        let possible = universalDataCache.opname.filter(o => String(o[2]).trim() === atm && new Date(String(o[1]).substring(0,10) + "T00:00:00") >= dTrx);
        if(possible.length > 0) {
            possible.sort((a,b) => new Date(String(a[1]).substring(0,10)) - new Date(String(b[1]).substring(0,10)));
            matchedOpname = possible[0];
        }
    }

    if(matchedOpname) {
        let opWaktu = String(matchedOpname[1]).substring(0,16).replace('T', ' Pukul ');
        let sSblm = parseFloat(matchedOpname[3]) || 0;
        let sTmbh = parseFloat(matchedOpname[4]) || 0;
        let sFisik = parseFloat(matchedOpname[6]) || 0;
        let sSelisih = parseFloat(matchedOpname[7]) || 0;
        let diffColor = sSelisih === 0 ? 'secondary' : (sSelisih > 0 ? 'success' : 'danger');

        html += `
        <div class="timeline-node warning fade-in" style="animation-delay: 0.2s;">
            <div class="timeline-card">
                <div class="d-flex justify-content-between align-items-center mb-2">
                    <span class="badge bg-warning text-dark rounded-pill fw-bold"><i class="bi bi-2-circle-fill"></i> Data Opname Fisik Ditemukan</span>
                    <small class="text-muted fw-bold tabular-nums"><i class="bi bi-calendar-check"></i> ${opWaktu}</small>
                </div>
                <div class="info-grid mt-3">
                    <div class="info-box text-center"><span>Saldo Tersisa (Sistem)</span><strong class="tabular-nums">${formatRp(sSblm)}</strong></div>
                    <div class="info-box text-center"><span>Kas Baru Ditambahkan</span><strong class="tabular-nums text-primary">${formatRp(sTmbh)}</strong></div>
                    <div class="info-box text-center"><span>Uang Fisik Dihitung</span><strong class="tabular-nums text-dark">${formatRp(sFisik)}</strong></div>
                    <div class="info-box text-center border-${diffColor}-subtle bg-${diffColor}-subtle">
                        <span class="text-${diffColor}">Total Selisih Fisik</span>
                        <strong class="tabular-nums text-${diffColor}">${formatRp(Math.abs(sSelisih))}</strong>
                    </div>
                </div>
            </div>
        </div>`;
    } else {
        html += `
        <div class="timeline-node secondary fade-in" style="animation-delay: 0.2s;">
            <div class="timeline-card bg-light opacity-75 border-0 shadow-none">
                <span class="badge bg-secondary rounded-pill mb-2"><i class="bi bi-2-circle-fill"></i> Riwayat Opname Fisik</span>
                <p class="mb-0 text-muted small fst-italic">Sistem belum menemukan Berita Acara Opname fisik ATM yang relevan dengan tanggal transaksi ini.</p>
            </div>
        </div>`;
    }

    // ==========================================
    // NODE 3: RESOLUSI & TINDAK LANJUT
    // ==========================================
    if (isSelesai) {
        html += `
        <div class="timeline-node fade-in" style="animation-delay: 0.3s; --primary-color: var(--primary-color);">
            <div class="timeline-card border-primary" style="background: rgba(124, 58, 237, 0.03);">
                <div class="d-flex justify-content-between align-items-center mb-3">
                    <span class="badge bg-primary rounded-pill"><i class="bi bi-3-circle-fill"></i> Penyelesaian Kasus (Closed)</span>
                    <small class="text-primary fw-bold tabular-nums"><i class="bi bi-calendar-event"></i> ${detailJSON.tglSelesai || tglAnalisa}</small>
                </div>
                <p class="mb-3 text-dark small fw-medium pb-3 border-bottom border-primary-subtle"><i class="bi bi-quote fs-5 text-primary opacity-50"></i> ${reasonText}</p>
                
                <div class="info-grid mb-3">
                    <div class="info-box"><span>Jenis Trx:</span><strong>${detailJSON.trx || '-'}</strong></div>
                    <div class="info-box"><span>Problem Utama:</span><strong>${detailJSON.problem || '-'}</strong></div>
                    <div class="info-box"><span>Rek. Tujuan (Kredit):</span><strong class="tabular-nums">${detailJSON.rek || '-'}</strong></div>
                    <div class="info-box"><span>Nama Nasabah:</span><strong class="text-truncate d-block" title="${detailJSON.nama || '-'}">${detailJSON.nama || '-'}</strong></div>
                </div>
                
                <button class="btn btn-primary rounded-pill fw-bold shadow-sm w-100 bouncy-hover" onclick="generateBA('${rawStr}')">
                    <i class="bi bi-printer-fill me-1"></i> Cetak Dokumen Resolusi (B/A)
                </button>
            </div>
        </div>`;
    } else {
        html += `
        <div class="timeline-node danger fade-in" style="animation-delay: 0.3s;">
            <div class="timeline-card" style="border: 2px dashed var(--danger-color); background: #fffcfc;">
                <span class="badge bg-danger rounded-pill mb-2"><i class="bi bi-hourglass-split"></i> Status Saat Ini: Menggantung</span>
                <h6 class="fw-bold text-danger mb-1 mt-1">Menunggu Tindakan Administrasi</h6>
                <p class="mb-3 text-dark small">Anomali ini belum diselesaikan. Anda dapat langsung mengeksekusi penyelesaian dan menerbitkan Berita Acara dari sini.</p>
                <button class="btn btn-success rounded-pill fw-bold shadow-sm w-100 bouncy-hover" onclick="resolveFromAuditTrail('${rawStr}')">
                    <i class="bi bi-check2-circle me-1"></i> Selesaikan Kasus Ini Sekarang
                </button>
            </div>
        </div>`;
    }

    document.getElementById('jejakTimeline').innerHTML = html;
    new bootstrap.Modal(document.getElementById('jejakModal')).show();
};

superApp.printLaporan = function() {
    const style = document.createElement('style');
    style.innerHTML = `@page { size: A4 landscape; margin: 10mm; }`;
    document.head.appendChild(style); window.print(); setTimeout(() => style.remove(), 1000); 
};

function formatDateIndo(dateObj) {
    const hariArr = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
    const bulanArr = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
    return `${hariArr[dateObj.getDay()]}, ${String(dateObj.getDate()).padStart(2,'0')} ${bulanArr[dateObj.getMonth()]} ${dateObj.getFullYear()}`;
}

// ==========================================
// DASBOR EXECUTIVE (LIVE METRICS)
// ==========================================
function renderDashboard() {
    if (!document.getElementById('dashTotalTrx')) return; // Pengaman jika elemen belum siap

    // 1. Update Teks Bulan
    const bulanArr = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
    let period = getActivePeriod();
    let y = period.substring(2,6); let m = parseInt(period.substring(0,2)) - 1;
    
    // Simpan nama bulan ke dalam variabel agar bisa dipakai di banyak tempat
    let namaBulanLengkap = `${bulanArr[m]} ${y}`; 
    document.getElementById('dashBulan').innerText = `Periode Aktif: ${namaBulanLengkap}`;

    // ==========================================
    // [TAMBAHAN]: Update Contextual Badge & Watermark Analisa AI
    // ==========================================
    let badgeAnalisa = document.getElementById('analisaMonthBadge');
    let watermarkAnalisa = document.getElementById('watermarkMonth');
    if (badgeAnalisa) badgeAnalisa.innerHTML = `<i class="bi bi-calendar-event me-1"></i> ${namaBulanLengkap}`;
    if (watermarkAnalisa) watermarkAnalisa.innerText = namaBulanLengkap.toUpperCase();


    // 2. Hitung Data Master (Trx)
    let glCount = databaseData.gl ? databaseData.gl.length : 0;
    let ejCount = databaseData.ej ? databaseData.ej.length : 0;
    document.getElementById('dashTotalTrx').innerText = formatNum(glCount + ejCount);
    document.getElementById('dashSubTrx').innerText = `GL: ${formatNum(glCount)} | EJ: ${formatNum(ejCount)}`;

    // 3. Hitung Analisa (Selisih)
    let selisihLebih = 0, selisihKurang = 0, selisihSelesai = 0;
    let nomLebih = 0, nomKurang = 0, nomSelesai = 0;

    (globalSelisihData || []).forEach(r => {
        let stat = String(r[5]).toLowerCase();
        let nom = Math.abs(parseFloat(r[3]) || 0);
        if(stat === 'belum') {
            if(r[4] === 'SELISIH LEBIH') { selisihLebih++; nomLebih += nom; }
            else { selisihKurang++; nomKurang += nom; }
        } else {
            selisihSelesai++; nomSelesai += nom;
        }
    });

    let totalGantung = selisihLebih + selisihKurang;
    let totalKasus = totalGantung + selisihSelesai;
    let rate = totalKasus === 0 ? 100 : Math.round((selisihSelesai / totalKasus) * 100);

    document.getElementById('dashTotalGantung').innerText = formatNum(totalGantung);
    document.getElementById('dashSubGantung').innerText = `Lebih: ${selisihLebih} | Kurang: ${selisihKurang}`;
    document.getElementById('dashTotalSelesai').innerText = formatNum(selisihSelesai);
    
    document.getElementById('dashNomLebih').innerText = formatRp(nomLebih);
    document.getElementById('dashNomKurang').innerText = formatRp(nomKurang);
    document.getElementById('dashNomSelesai').innerText = formatRp(nomSelesai);
    
    document.getElementById('dashRateTxt').innerText = rate + "%";
    document.getElementById('dashRateBar').style.width = rate + "%";
    // Ganti warna bar sesuai persentase
    let bar = document.getElementById('dashRateBar');
    bar.className = rate === 100 ? "progress-bar bg-success progress-bar-striped progress-bar-animated" : 
                    rate > 50 ? "progress-bar bg-primary progress-bar-striped progress-bar-animated" : 
                    "progress-bar bg-danger progress-bar-striped progress-bar-animated";

    // 4. Hitung Opname (Semua Waktu)
    let opnameCount = globalOpnameData ? globalOpnameData.length : 0;
    let totSelisihOpname = 0;
    (globalOpnameData || []).forEach(r => { totSelisihOpname += Math.abs(parseFloat(r[7]) || 0); });
    document.getElementById('dashTotalOpname').innerText = formatNum(opnameCount);
    document.getElementById('dashSubOpname').innerText = `Penyelesaian Fisik: ${formatRp(totSelisihOpname)}`;

    // 5. Kesimpulan Teks AI
    let aiText = "Semua mesin terpantau aman dan berimbang. Kinerja rekonsiliasi yang sangat baik!";
    if (glCount === 0 && ejCount === 0) aiText = "Database kosong. Silakan upload data GL dan EJ terbaru untuk memulai hari ini.";
    else if (totalGantung > 0) aiText = `Terdapat <b class="text-warning">${totalGantung} anomali</b> (selisih) senilai <b class="text-danger">${formatRp(nomLebih + nomKurang)}</b> yang belum diselesaikan. Segera cek menu Analisa!`;
    else if (rate === 100 && totalKasus > 0) aiText = `Luar Biasa! <b class="text-success">100% kasus anomali</b> telah berhasil Anda selesaikan dan tutup. Laporan siap dicetak.`;
    
    document.getElementById('dashAiText').innerHTML = aiText;
    updateNavigationBadges();
    updatePeriodWorkloadStatus();
}

// Command Center: seluruh metrik dihitung dari state yang sudah dimuat aplikasi.
// Tidak menyimpulkan status online/offline perangkat ATM dari keberadaan data EJ.
function renderATMCommandCenter() {
    const set = (id, value) => { const el = document.getElementById(id); if (el) el.textContent = String(value); };
    const gl = Array.isArray(databaseData.gl) ? databaseData.gl : [];
    const ej = Array.isArray(databaseData.ej) ? databaseData.ej : [];
    const cases = Array.isArray(globalSelisihData) ? globalSelisihData : [];
    const open = cases.filter(r => String(r[5] || '').toLowerCase() === 'belum');
    const closed = cases.length - open.length;
    const verify = ej.filter(r => String(r[5] || '').toUpperCase().includes('PERLU VERIFIKASI'));
    const total = gl.length + ej.length;
    const rate = cases.length ? Math.round((closed / cases.length) * 100) : 100;
    set('ccTotalTrx', formatNum(total)); set('ccSourceBreakdown', `GL ${formatNum(gl.length)} · EJ ${formatNum(ej.length)}`);
    set('ccOpenCases', formatNum(open.length)); set('ccClosedCases', formatNum(closed));
    set('ccResolutionRate', `Tingkat resolusi ${rate}%`); set('ccVerifyCount', formatNum(verify.length));
    set('ccFlowVerify', formatNum(verify.length)); set('ccFlowOpen', formatNum(open.length)); set('ccFlowClosed', formatNum(closed));
    const periodLabel = document.getElementById('ccPeriodLabel');
    if (periodLabel) { const p = getActivePeriod(); const mm = parseInt(p.substring(0,2),10)-1; const yy=p.substring(2,6); const months=['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember']; periodLabel.textContent = `${months[mm] || ''} ${yy}`; }
    const conn = document.getElementById('ccConnectionLabel'); if (conn) conn.textContent = navigator.onLine ? 'Jaringan tersedia' : 'Perangkat offline';
    const ranking = document.getElementById('ccAtmRanking');
    if (ranking) {
        const counts = new Map();
        open.forEach(r => { const atm = String(r[1] || 'ID ATM tidak tersedia').trim() || 'ID ATM tidak tersedia'; counts.set(atm, (counts.get(atm)||0)+1); });
        const rows = Array.from(counts.entries()).sort((a,b)=>b[1]-a[1]).slice(0,5);
        ranking.replaceChildren();
        if (!rows.length) { const empty=document.createElement('div'); empty.className='atm-empty-state'; empty.textContent=cases.length ? 'Tidak ada kasus selisih terbuka pada periode ini.' : 'Belum ada data kasus untuk ditampilkan.'; ranking.appendChild(empty); }
        else rows.forEach(([atm,count],i)=>{ const row=document.createElement('div'); row.className='atm-ranking-row'; const label=document.createElement('span'); label.className='atm-rank-number'; label.textContent=String(i+1).padStart(2,'0'); const name=document.createElement('b'); name.textContent=atm; const meter=document.createElement('span'); meter.className='atm-rank-meter'; const fill=document.createElement('i'); fill.style.width=`${Math.max(8, count/rows[0][1]*100)}%`; meter.appendChild(fill); const value=document.createElement('strong'); value.textContent=`${count} kasus`; row.append(label,name,meter,value); ranking.appendChild(row); });
    }
}

// ==========================================
// NOTIFIKASI MENU NAVIGASI (LIVE BADGES)
// ==========================================
function updateNavigationBadges() {
    // 1. Lencana Menu Analisa (Kasus Selisih Gantung)
    let totalGantung = 0;
    (globalSelisihData || []).forEach(r => {
        if (String(r[5]).toLowerCase() === 'belum') totalGantung++;
    });

    const badgeAn = document.getElementById('navBadgeAnalisa');
    const badgeAnMob = document.getElementById('navBadgeAnalisaMobile');
    if (totalGantung > 0) {
        if(badgeAn) { badgeAn.innerText = totalGantung; badgeAn.classList.remove('d-none'); badgeAn.classList.add('pulse-animation'); }
        if(badgeAnMob) { badgeAnMob.innerText = totalGantung; badgeAnMob.classList.remove('d-none'); }
    } else {
        if(badgeAn) { badgeAn.classList.add('d-none'); badgeAn.classList.remove('pulse-animation'); }
        if(badgeAnMob) badgeAnMob.classList.add('d-none');
    }

    // 2. Lencana Menu Data Master (Total Baris Data)
    let totalTrx = (databaseData.gl ? databaseData.gl.length : 0) + (databaseData.ej ? databaseData.ej.length : 0);
    const badgeDm = document.getElementById('navBadgeMaster');
    if(badgeDm) {
        if(totalTrx > 0) {
            // Format angka ribuan (cth: 1500 jadi 1.5k)
            badgeDm.innerText = totalTrx >= 1000 ? (totalTrx / 1000).toFixed(1) + 'k' : totalTrx;
            badgeDm.classList.remove('d-none');
        } else {
            badgeDm.classList.add('d-none');
        }
    }

    // 3. Lencana Menu Upload (Peringatan Jika EJ/GL Belum Seimbang)
    // Mengecek apakah fungsi Asisten Rekomendasi memunculkan banner peringatan
    setTimeout(() => {
        const badgeUp = document.getElementById('navBadgeUpload');
        const badgeUpMob = document.getElementById('navBadgeUploadMobile');
        let isWarning = document.querySelectorAll('.data-completeness-banner .alert').length > 0;
        
        if (isWarning) {
            if(badgeUp) badgeUp.classList.remove('d-none');
            if(badgeUpMob) badgeUpMob.classList.remove('d-none');
        } else {
            if(badgeUp) badgeUp.classList.add('d-none');
            if(badgeUpMob) badgeUpMob.classList.add('d-none');
        }
    }, 500); // Tunggu sebentar agar banner completeness selesai di-render
}

// ==========================================
// 12. SMART ONBOARDING WIZARD
// ==========================================
let currentOnboardingStep = 1;
const totalOnboardingSteps = 5;

superApp.openOnboarding = function() {
    new bootstrap.Modal(document.getElementById('onboardingModal')).show();
};

superApp.nextOnboardingStep = function() {
    if (currentOnboardingStep < totalOnboardingSteps) {
        // Hilangkan yang lama
        document.getElementById(`step${currentOnboardingStep}`).classList.remove('active');
        document.querySelectorAll('.step-indicator')[currentOnboardingStep-1].classList.remove('active');
        
        currentOnboardingStep++;
        
        // Munculkan yang baru
        document.getElementById(`step${currentOnboardingStep}`).classList.add('active');
        document.querySelectorAll('.step-indicator')[currentOnboardingStep-1].classList.add('active');
        
        // Ubah tombol di step terakhir
        if (currentOnboardingStep === totalOnboardingSteps) {
            let btn = document.getElementById('btnNextOnboarding');
            btn.innerHTML = '<i class="bi bi-stars"></i> Mulai Bekerja';
            btn.classList.remove('btn-primary');
            btn.classList.add('btn-dark');
            btn.onclick = superApp.closeOnboarding;
        }
    }
};

superApp.closeOnboarding = function() {
    const modalInstance = bootstrap.Modal.getInstance(document.getElementById('onboardingModal'));
    if (modalInstance) modalInstance.hide();
    
    // Tanamkan ke memori LocalStorage agar tidak muncul lagi besok
    localStorage.setItem('reconOnboardingDone', 'true');
    
    // Beri sapaan penutup manis
    setTimeout(() => {
        PlayfulAlert.fire({
            title: 'Siap Dimulai!',
            text: 'Selamat bekerja. Dasbor Anda sudah siap menerima data.',
            icon: 'success',
            timer: 2500,
            showConfirmButton: false
        });
    }, 500);
};

// Deteksi Otomatis Saat Aplikasi Dimuat
document.addEventListener("DOMContentLoaded", () => {
    // Jika belum ada memori 'reconOnboardingDone' di browser
    if (!localStorage.getItem('reconOnboardingDone')) {
        setTimeout(superApp.openOnboarding, 1500); // Munculkan popup setelah loading selesai (1.5 detik)
    }
});

// ==========================================
// E-DOCUMENT VERIFIER (MODE SCAN AUDITOR VANILLA JS)
// ==========================================
async function runEDocumentVerifier() {
    // Membaca URL Parameter langsung dari Browser
    const urlParams = new URLSearchParams(window.location.search);
    const verifyMode = urlParams.get('verify');
    
    // Jika tidak ada parameter verify di URL (berarti buka web normal), abaikan dan jangan lakukan apa-apa
    if (!verifyMode) return; 

    // 1. Sembunyikan Seluruh Elemen UI Aplikasi untuk Mode Auditor
    let sidebar = document.querySelector('.sidebar'); if(sidebar) sidebar.classList.replace('d-md-block', 'd-none');
    let botNav = document.querySelector('.floating-bottom-nav'); if(botNav) botNav.classList.add('d-none');
    let topHeader = document.querySelector('.bg-gradient-playful'); if(topHeader) topHeader.classList.add('d-none');
    let mainContent = document.querySelector('.main-content'); 
    if(mainContent) { mainContent.classList.remove('col-md-9', 'ms-sm-auto', 'col-lg-10', 'px-md-4'); mainContent.classList.add('col-12', 'px-2'); }
    document.body.style.paddingTop = '0';
    document.body.style.backgroundColor = '#f8f9fa';

    PlayfulAlert.fire({ title: 'Memverifikasi Dokumen', html: 'Menghubungkan ke Database Cloud Bankaltimtara...', allowOutsideClick: false }); 
    PlayfulAlert.showLoading();

    try {
        await fetchConfig();
        const result = await apiCall('getUniversal');
        
        if(result && result.success) {
            Swal.close();
            let uniData = result.data;
            
            // 3A. Logika Verifikasi BA Penyelesaian
            if (verifyMode === 'ba') {
                let resi = urlParams.get('resi'); let atm = urlParams.get('atm');
                let rowData = uniData.selisih.find(r => String(r[1]).trim() === atm && String(r[2]).trim() === resi);
                
                if (rowData) {
                    generateBA(encodeURIComponent(JSON.stringify(rowData)));
                    // Ubah tombol Modal agar sesuai dengan tampilan Verifikator
                    document.querySelector('#beritaAcaraModal .modal-footer').innerHTML = `<div class="alert alert-success w-100 text-center mb-0 fw-bold border-0 shadow-sm" style="font-size: 1.1rem;"><i class="bi bi-shield-fill-check fs-4 d-block mb-1"></i> E-Document Valid & Terverifikasi Database Sistem</div>`;
                } else {
                    PlayfulAlert.fire('Tidak Ditemukan', 'QR Code tidak valid atau dokumen telah dihapus dari database.', 'error');
                }
            } 
            // 3B. Logika Verifikasi BA Opname
            else if (verifyMode === 'opname') {
                let atm = urlParams.get('atm'); let tgl = urlParams.get('tgl');
                let rowData = uniData.opname.find(r => String(r[2]).trim() === atm && String(r[1]).substring(0,10) === tgl);
                
                if (rowData) {
                    printRiwayatBAOpname(encodeURIComponent(JSON.stringify(rowData)));
                    document.querySelector('#baOpnameModal .modal-footer').innerHTML = `<div class="alert alert-success w-100 text-center mb-0 fw-bold border-0 shadow-sm" style="font-size: 1.1rem;"><i class="bi bi-shield-fill-check fs-4 d-block mb-1"></i> E-Document Valid & Terverifikasi Database Sistem</div>`;
                } else {
                    PlayfulAlert.fire('Tidak Ditemukan', 'QR Code B/A Opname tidak valid.', 'error');
                }
            }
        }
    } catch (e) { PlayfulAlert.fire('Error', 'Gagal memverifikasi dokumen dari server.', 'error'); }
}

// Memicu pengecekan otomatis saat aplikasi selesai dimuat
document.addEventListener("DOMContentLoaded", () => {
    runEDocumentVerifier();
});

// ==========================================
// AUTO-DETECT MESIN ATM (SMART SUGGESTION)
// ==========================================
function populateAtmSuggestions() {
    let atmSet = new Set();
    
    // 1. Ekstrak dari Pengaturan Penanggung Jawab Teller
    if (typeof globalConfig !== 'undefined') {
        Object.keys(globalConfig).forEach(key => {
            if (key.startsWith('cfgTeller_')) atmSet.add(key.replace('cfgTeller_', '').toUpperCase());
        });
    }
    
    // 2. Ekstrak dari Riwayat Opname Sebelumnya
    if (typeof globalOpnameData !== 'undefined') {
        globalOpnameData.forEach(r => {
            if (r[2]) atmSet.add(String(r[2]).trim().toUpperCase());
        });
    }
    
    // Masukkan semua ID unik yang ditemukan ke dalam Datalist
    const dlAtm = document.getElementById('dl-atm');
    if (dlAtm) {
        dlAtm.innerHTML = '';
        atmSet.forEach(atm => {
            if(atm && atm.length > 2) dlAtm.innerHTML += `<option value="${atm}">`;
        });
    }
}

// Pasang pendeteksi otomatis saat petugas mengeklik/fokus ke kolom ID Mesin ATM
document.addEventListener("DOMContentLoaded", () => {
    let opAtmInput = document.getElementById('opAtmId');
    if(opAtmInput) {
        opAtmInput.addEventListener('focus', populateAtmSuggestions);
        opAtmInput.addEventListener('click', populateAtmSuggestions);
    }
});

// ==========================================
// FUNGSI NAVIGASI GESER BULAN (KALENDER)
// ==========================================
function geserBulan(arah) {
    const inputPeriod = document.getElementById('globalPeriod');
    if (!inputPeriod || !inputPeriod.value) return;

    // Ambil tahun dan bulan saat ini dari input (Format input type="month" adalah YYYY-MM)
    let [year, month] = inputPeriod.value.split('-');
    year = parseInt(year, 10);
    month = parseInt(month, 10);

    // Tambah / Kurangi bulan berdasarkan arah tombol (-1 atau +1)
    month += arah;

    // Logika jika menyeberang tahun (Desember ke Januari atau sebaliknya)
    if (month > 12) {
        month = 1;
        year += 1;
    } else if (month < 1) {
        month = 12;
        year -= 1;
    }

    // Format kembali ke YYYY-MM (Pastikan angka bulan selalu 2 digit, misal: 08)
    let newMonth = month < 10 ? '0' + month : month;
    inputPeriod.value = `${year}-${newMonth}`;

    // Membangkitkan "Trigger" seolah-olah pengguna mengklik langsung input bulan
    // Ini akan otomatis memanggil fungsi superApp.changePeriod() milik Anda
    inputPeriod.dispatchEvent(new Event('change'));
}

// ==========================================
// INTERACTIVE GUIDED TOUR: OPNAME ATM (SPOTLIGHT EDITION)
// ==========================================

// Fungsi pembersih sorotan (Diperbarui)
function clearTourSpotlight() {
    document.querySelectorAll('.tour-spotlight').forEach(el => {
        el.classList.remove('tour-spotlight');
    });
    // Kembalikan Sidebar dan Header ke posisi normal
    document.body.classList.remove('tour-active'); 
}

function startOpnameTour() {
    clearTourSpotlight();
    
    // AKTIFKAN MODE TOUR: Tenggelamkan Sidebar dan Header
    document.body.classList.add('tour-active'); 

    let tabForm = document.getElementById('tab-op-form');
    if (tabForm) tabForm.click();

    Swal.fire({
        title: '🏦 Selamat Datang di Modul Opname',
        html: 'Tur profesional ini akan memandu Anda memahami cara menghitung uang fisik laci dan mencetak Berita Acara.',
        icon: 'info',
        position: 'center',
        backdrop: false, // Tetap matikan backdrop bawaan
        confirmButtonText: 'Mulai Tur (<span id="tour-step">1</span>/4)',
        confirmButtonColor: '#4f46e5',
        allowOutsideClick: false,
        showCancelButton: true,
        cancelButtonText: 'Lewati',
        // Trik Khusus: Berikan efek spotlight langsung ke kotak dialog ini untuk Step 1
        customClass: { popup: 'rounded-4 shadow-lg tour-spotlight' } 
    }).then((result) => {
        if (result.isConfirmed) {
            tourStep2();
        } else {
            // Jika user klik "Lewati" di awal, bersihkan layar
            clearTourSpotlight();
        }
    });
}

function tourStep2() {
    clearTourSpotlight();
    
    // Cari elemen input, lalu sorot SELURUH KARTU pembungkusnya
    let inputEl = document.getElementById('opAtmId');
    if (inputEl) {
        let cardEl = inputEl.closest('.card'); // Mencari kartu induknya
        if (cardEl) {
            cardEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
            cardEl.classList.add('tour-spotlight');
        }
    }

    Swal.fire({
        title: '1️⃣ Identitas Mesin & Waktu',
        html: 'Ketik atau pilih <b>ID Mesin ATM</b>. Tentukan juga waktu pelaksanaan opname dan ubah nama <b>Security</b> jika diperlukan.',
        icon: 'question',
        position: 'bottom-end', // Pop-up pindah ke pojok kanan bawah agar tidak menutupi sorotan
        backdrop: false,
        confirmButtonText: 'Selanjutnya (2/4) <i class="bi bi-arrow-right"></i>',
        confirmButtonColor: '#4f46e5',
        allowOutsideClick: false,
        showCancelButton: true,
        cancelButtonText: 'Batal',
    }).then((result) => {
        if (result.isConfirmed) {
            tourStep3();
        } else {
            clearTourSpotlight();
        }
    });
}

function tourStep3() {
    clearTourSpotlight();
    
    // Sorot SELURUH KARTU Kalkulator
    let inputEl = document.getElementById('opFisik');
    if (inputEl) {
        let cardEl = inputEl.closest('.card');
        if (cardEl) {
            cardEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
            cardEl.classList.add('tour-spotlight');
        }
    }

    Swal.fire({
        title: '2️⃣ Kalkulator Rekonsiliasi Kas',
        html: 'Masukkan saldo sistem dan uang <b>Fisik Laci</b>. Sistem akan otomatis menghitung selisih secara <i>Real-time</i>.',
        icon: 'warning',
        position: 'bottom-start', // Pop-up pindah ke pojok kiri bawah
        backdrop: false,
        confirmButtonText: 'Selanjutnya (3/4) <i class="bi bi-arrow-right"></i>',
        confirmButtonColor: '#4f46e5',
        allowOutsideClick: false,
        showCancelButton: true,
        cancelButtonText: 'Kembali',
    }).then((result) => {
        if (result.isConfirmed) {
            tourStep4();
        } else if (result.dismiss === Swal.DismissReason.cancel) {
            tourStep2();
        }
    });
}

function tourStep4() {
    clearTourSpotlight();
    
    // Sorot area Footer (Tombol Cetak & Simpan)
    let btnEl = document.querySelector('.card-footer');
    if (btnEl) {
        btnEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        btnEl.classList.add('tour-spotlight');
    }

    Swal.fire({
        title: '3️⃣ Pratinjau & Simpan',
        html: 'Tekan <b>Pratinjau</b> untuk melihat lembar A4 resmi. Jika sudah klop, tekan <b>Simpan ke Database</b>.',
        icon: 'success',
        position: 'top', // Pop-up pindah ke atas
        backdrop: false,
        confirmButtonText: 'Selesai 🚀',
        confirmButtonColor: '#198754',
        allowOutsideClick: false,
        showCancelButton: true,
        cancelButtonText: 'Kembali',
    }).then((result) => {
        clearTourSpotlight(); // Bersihkan semua sorotan saat selesai
        if (result.dismiss === Swal.DismissReason.cancel) {
            tourStep3();
        } else {
            Swal.fire({
                title: '🎉 Tur Selesai!',
                text: 'Anda sekarang siap menggunakan modul Opname ATM.',
                icon: 'success',
                timer: 2000,
                showConfirmButton: false
            });
        }
    });
}

// ==========================================
// GENERATOR LAPORAN REKAPITULASI (MONTHLY PIPELINE)
// ==========================================
function bukaGeneratorPipeline() {
    // Set default input bulan ke bulan yang sedang aktif di Dasbor
    const globalPeriod = document.getElementById('globalPeriod').value;
    const inputBulan = document.getElementById('inputBulanPipeline');
    if(inputBulan && globalPeriod) {
        inputBulan.value = globalPeriod;
    }
    
    // Tampilkan modal
    new bootstrap.Modal(document.getElementById('pipelineModal')).show();
    
    // Langsung generate data untuk pertama kali dibuka
    generatePipelineReport();
}

function generatePipelineReport() {
    const bulanDipilih = document.getElementById('inputBulanPipeline').value; // format YYYY-MM
    if (!bulanDipilih) return;

    const [year, month] = bulanDipilih.split('-');
    const namaBulan = new Date(year, month - 1, 1).toLocaleString('id-ID', { month: 'long', year: 'numeric' });
    
    // Set Header Kertas
    document.getElementById('pipe_periode_text').textContent = namaBulan.toUpperCase();
    document.getElementById('pipe_cabang').textContent = (globalConfig.cfgCabang || 'KANTOR CABANG...').toUpperCase();
    document.getElementById('pipe_kota').textContent = (globalConfig.cfgCabang || 'Kota').split(' ')[0] || 'Kota';
    
    // Set Tanda Tangan
    document.getElementById('pipe_teller').textContent = 'TELLER BERTUGAS'; // Bisa disesuaikan
    document.getElementById('pipe_admin').textContent = globalConfig.cfgAdmin || 'ADMIN';
    document.getElementById('pipe_pimpinan').textContent = globalConfig.cfgPimpinan || 'PIMPINAN';
    
    // Tanggal Cetak (Hari ini)
    const today = new Date().toLocaleString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' });
    document.getElementById('pipe_tgl_cetak').textContent = today;

    // --- PROSES PERHITUNGAN DATA ---
    const sourceArr = (universalDataCache && Array.isArray(universalDataCache.selisih) && universalDataCache.selisih.length > 0)
        ? universalDataCache.selisih
        : (Array.isArray(globalSelisihData) ? globalSelisihData : []);

    let filteredData = sourceArr.filter(r => String(r[0] || '').substring(0, 7) === bulanDipilih);
    
    let totKasus = 0;
    let totSelesai = 0;
    let totGantung = 0;
    let nominalGantung = 0;
    let trHTML = '';

    if (filteredData.length === 0) {
        trHTML = `<tr><td colspan="7" class="text-center py-4 fw-bold text-muted">TIDAK ADA KASUS SELISIH PADA BULAN INI.</td></tr>`;
    } else {
        filteredData.forEach((row, index) => {
            totKasus++;
            const tglStr = String(row[0] || '').substring(0, 10);
            const atmId = String(row[1] || '-');
            const resi = String(row[2] || '-');
            const nominalVal = Math.abs(parseFloat(row[3]) || 0);
            const jenis = String(row[4] || '').toUpperCase();
            const isSelesai = String(row[5] || '').toLowerCase() !== 'belum';
            const rawKet = String(row[6] || '-').split('|||')[0].trim();

            let statusBadge = isSelesai ? 'SELESAI' : 'MENGGANTUNG';
            if (isSelesai) totSelesai++;
            else { totGantung++; nominalGantung += nominalVal; }

            const formatNominal = jenis.includes('KURANG') ? `( ${formatRp(nominalVal)} )` : formatRp(nominalVal);

            trHTML += `
                <tr>
                    <td class="text-center">${index + 1}</td>
                    <td class="text-center">${tglStr}</td>
                    <td class="text-center fw-bold">${atmId}</td>
                    <td class="text-center tabular-nums">${resi}</td>
                    <td class="text-end pe-2 tabular-nums fw-bold">${formatNominal}</td>
                    <td class="text-center fw-bold ${isSelesai ? 'text-success' : 'text-danger'}">${statusBadge}</td>
                    <td><span class="small">${rawKet || '-'}</span></td>
                </tr>
            `;
        });
    }

    document.getElementById('pipe_sum_kasus').textContent = totKasus;
    document.getElementById('pipe_sum_selesai').textContent = totSelesai;
    document.getElementById('pipe_sum_gantung').textContent = totGantung;
    document.getElementById('pipe_sum_nominal').textContent = formatRp(nominalGantung);
    
    // Isi Tabel Detail
    document.getElementById('pipe_tbody').innerHTML = trHTML;
}

// ==========================================
// INTERACTIVE GUIDED TOUR: ANALISA AI (CROSS-PAGE EDITION)
// ==========================================

function startAnalisaTour() {
    clearTourSpotlight();
    document.body.classList.add('tour-active'); 
    showPage('analisa'); // Pastikan user berada di halaman analisa

    Swal.fire({
        title: '🧠 Selamat Datang di Otak AI',
        html: 'Ini adalah jantung utama aplikasi ReconPro. Modul ini akan mencocokkan ribuan baris data <b>Sistem (GL)</b> dan <b>Mesin (EJ)</b> dalam hitungan detik untuk melacak selisih uang.',
        icon: 'info',
        position: 'center',
        backdrop: false, 
        confirmButtonText: 'Mulai Tur (<span id="tour-step">1</span>/5)',
        confirmButtonColor: '#4f46e5',
        allowOutsideClick: false,
        showCancelButton: true,
        cancelButtonText: 'Lewati',
        customClass: { popup: 'rounded-4 shadow-lg tour-spotlight' } 
    }).then((result) => {
        if (result.isConfirmed) {
            tourAnalisaStep2();
        } else {
            clearTourSpotlight();
        }
    });
}

function tourAnalisaStep2() {
    clearTourSpotlight();
    
    // Keajaiban: Navigasi otomatis ke halaman Pusat Data -> Upload
    showPage('pusatdata');
    let tabUpload = document.getElementById('tab-data-upload');
    if (tabUpload) tabUpload.click();

    // Beri jeda 400ms agar animasi pindah halaman selesai sebelum mencari elemen
    setTimeout(() => {
        let dzGL = document.getElementById('dzGL');
        let dzEJ = document.getElementById('dzEJ');
        
        if (dzGL && dzEJ) {
            dzGL.closest('.row').scrollIntoView({ behavior: 'smooth', block: 'center' });
            dzGL.classList.add('tour-spotlight');
            dzEJ.classList.add('tour-spotlight');
        }

        Swal.fire({
            title: '1️⃣ Tarik Data (Pusat Data)',
            html: 'Sebelum AI bisa bekerja, Anda harus mengunggah datanya. Tarik & lepas file mentah <b>GL (Sistem)</b> dan file Jurnal <b>EJ (Mesin)</b> ke dalam kotak ini.',
            icon: 'question',
            position: 'bottom', // Pop-up di bawah agar tidak menutupi kotak
            backdrop: false,
            confirmButtonText: 'Selanjutnya (2/5) <i class="bi bi-arrow-right"></i>',
            confirmButtonColor: '#4f46e5',
            allowOutsideClick: false,
            showCancelButton: true,
            cancelButtonText: 'Kembali',
        }).then((result) => {
            if (dzGL) dzGL.classList.remove('tour-spotlight');
            if (dzEJ) dzEJ.classList.remove('tour-spotlight');

            if (result.isConfirmed) {
                tourAnalisaStep3();
            } else if (result.dismiss === Swal.DismissReason.cancel) {
                startAnalisaTour();
            }
        });
    }, 400);
}

function tourAnalisaStep3() {
    clearTourSpotlight();
    
    // Auto-kembali ke halaman Analisa
    showPage('analisa');

    setTimeout(() => {
        let btnRun = document.getElementById('btnRunAnalisa');
        if (btnRun) {
            btnRun.scrollIntoView({ behavior: 'smooth', block: 'center' });
            btnRun.classList.add('tour-spotlight');
        }

        Swal.fire({
            title: '2️⃣ Eksekusi Pencocokan',
            html: 'Setelah data diunggah, kembali ke menu ini dan tekan tombol <b>Jalankan Analisa AI</b>. Sistem akan otomatis mengawinkan data berdasarkan ID, Resi, dan Nominal.',
            icon: 'warning',
            position: 'bottom-end',
            backdrop: false,
            confirmButtonText: 'Selanjutnya (3/5) <i class="bi bi-arrow-right"></i>',
            confirmButtonColor: '#4f46e5',
            allowOutsideClick: false,
            showCancelButton: true,
            cancelButtonText: 'Kembali',
        }).then((result) => {
            if (result.isConfirmed) {
                tourAnalisaStep4();
            } else if (result.dismiss === Swal.DismissReason.cancel) {
                tourAnalisaStep2();
            }
        });
    }, 400);
}

function tourAnalisaStep4() {
    clearTourSpotlight();
    
    // Asumsi: Mencari baris kartu summary di menu analisa
    let rowCards = document.querySelector('#analisa .row'); 
    if (rowCards) {
        rowCards.scrollIntoView({ behavior: 'smooth', block: 'center' });
        rowCards.classList.add('tour-spotlight');
    }

    Swal.fire({
        title: '3️⃣ Pantauan Anomali',
        html: 'Hasil analisa instan akan ditampilkan di Dashboard ini. Anda bisa melihat total transaksi yang <b>Aman (Klop)</b>, serta rincian potensi <b>Uang Lebih</b> dan <b>Uang Kurang</b>.',
        icon: 'info',
        position: 'bottom',
        backdrop: false,
        confirmButtonText: 'Selanjutnya (4/5) <i class="bi bi-arrow-right"></i>',
        confirmButtonColor: '#4f46e5',
        allowOutsideClick: false,
        showCancelButton: true,
        cancelButtonText: 'Kembali',
    }).then((result) => {
        if (result.isConfirmed) {
            tourAnalisaStep5();
        } else if (result.dismiss === Swal.DismissReason.cancel) {
            tourAnalisaStep3();
        }
    });
}

function tourAnalisaStep5() {
    clearTourSpotlight();
    
    // Mencari tabel hasil analisa
    let tableEl = document.querySelector('#analisa .table-responsive'); 
    if (tableEl) {
        tableEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        tableEl.classList.add('tour-spotlight');
    }

    Swal.fire({
        title: '4️⃣ Tabel Resolusi & Tindak Lanjut',
        html: 'Tabel ini telah difilter <b>HANYA</b> menampilkan data bermasalah. Klik tombol <span class="badge bg-primary">Tindak Lanjut</span> pada tiap baris untuk membuat Berita Acara Penyelesaian.',
        icon: 'success',
        position: 'top',
        backdrop: false,
        confirmButtonText: 'Selesai 🚀',
        confirmButtonColor: '#198754',
        allowOutsideClick: false,
        showCancelButton: true,
        cancelButtonText: 'Kembali',
    }).then((result) => {
        clearTourSpotlight();
        if (result.dismiss === Swal.DismissReason.cancel) {
            tourAnalisaStep4();
        } else {
            Swal.fire({
                title: '🎉 Master Analisa AI',
                text: 'Anda sekarang siap membasmi selisih ATM dalam hitungan detik!',
                icon: 'success',
                timer: 2500,
                showConfirmButton: false
            });
        }
    });
}

/* =========================================================
   ATM 129 UX: pencarian, aksesibilitas, status dan pintasan
   Tidak menyimpan data nasabah/formulir ke localStorage.
   ========================================================= */
function uxToast(message, type = 'info', duration = 3200, action = null) {
    const region = document.getElementById('uxToastRegion');
    if (!region) return;
    const toast = document.createElement('div');
    toast.className = `ux-toast ${['success','warning','error'].includes(type) ? type : ''}`;
    toast.setAttribute('role', type === 'error' ? 'alert' : 'status');
    const msgSpan = document.createElement('span');
    msgSpan.textContent = String(message || 'Selesai');
    toast.appendChild(msgSpan);
    if (action && action.label && typeof action.onClick === 'function') {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ux-toast-action';
        btn.textContent = action.label;
        btn.addEventListener('click', () => { action.onClick(); toast.remove(); });
        toast.appendChild(btn);
    }
    region.appendChild(toast);
    window.setTimeout(() => { toast.style.opacity = '0'; toast.style.transform = 'translateY(6px)'; window.setTimeout(() => toast.remove(), 220); }, duration);
}

function uxSetConnectionStatus() {
    const online = navigator.onLine;
    const statusText = document.getElementById('appLiveStatusText');
    const dot = document.querySelector('#appLiveStatus .status-dot');
    const connectionText = document.getElementById('uxConnectionText');
    if (statusText) statusText.textContent = online ? 'Siap digunakan' : 'Offline — server tidak terjangkau';
    if (dot) dot.classList.toggle('is-offline', !online);
    if (connectionText) connectionText.textContent = online ? 'Perangkat terhubung ke jaringan; simpan data tetap menunggu konfirmasi server.' : 'Koneksi terputus. Data resmi belum tentu tersimpan; sambungkan kembali lalu muat ulang bila perlu.';
}

function uxUpdatePeriodEcho() {
    const input = document.getElementById('globalPeriod');
    const echo = document.getElementById('uxPeriodEcho');
    if (!input || !echo || !input.value) return;
    const [year, month] = input.value.split('-').map(Number);
    const date = new Date(year, month - 1, 1);
    echo.textContent = date.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
}

function uxRunQuickSearch(query) {
    const panel = document.getElementById('uxSearchResults');
    if (!panel) return;
    const q = String(query || '').trim().toLocaleLowerCase('id-ID');
    if (!q) { panel.classList.add('d-none'); panel.innerHTML = ''; return; }
    const navTargets = [
        {label:'Dasbor Utama', page:'dashboard', keywords:'dasbor dashboard ringkasan'},
        {label:'Opname ATM', page:'opname', keywords:'opname fisik berita acara opname'},
        {label:'Pusat Data', page:'pusatdata', keywords:'data gl ej upload master'},
        {label:'Analisa Selisih', page:'analisa', keywords:'analisa selisih transaksi investigasi penyelesaian'},
        {label:'Arsip Universal', page:'arsip', keywords:'arsip riwayat dokumen berita acara'},
    ];
    const navHits = navTargets.filter(x => `${x.label} ${x.keywords}`.toLocaleLowerCase('id-ID').includes(q));
    const section = document.querySelector('.page-section:not(.d-none)');
    const textHits = [];
    if (section) {
        const nodes = section.querySelectorAll('h1,h2,h3,h4,h5,h6,label,button,a,[role="button"]');
        for (const el of nodes) {
            const label = (el.innerText || el.getAttribute('aria-label') || '').trim().replace(/\s+/g,' ');
            if (label.length > 2 && label.toLocaleLowerCase('id-ID').includes(q) && !textHits.some(x => x.label === label)) {
                textHits.push({label:label.slice(0,100), el});
                if (textHits.length >= 8) break;
            }
        }
    }
    panel.innerHTML = '';
    const count = document.createElement('div'); count.className='search-count'; count.textContent = `${navHits.length + textHits.length} hasil pada menu dan halaman aktif`; panel.appendChild(count);
    navHits.forEach(hit => {
        const b=document.createElement('button'); b.type='button'; b.innerHTML=`<i class="bi bi-arrow-right-circle me-2 text-primary"></i>${hit.label}`;
        b.addEventListener('click',()=>{ showPage(hit.page); panel.classList.add('d-none'); const input=document.getElementById('globalQuickSearch'); if(input) input.value=''; }); panel.appendChild(b);
    });
    textHits.forEach(hit => {
        const b=document.createElement('button'); b.type='button'; b.innerHTML=`<i class="bi bi-search me-2 text-secondary"></i>${hit.label.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}`;
        b.addEventListener('click',()=>{ panel.classList.add('d-none'); hit.el.scrollIntoView({behavior:'smooth',block:'center'}); hit.el.focus?.({preventScroll:true}); hit.el.classList.add('ux-search-highlight'); setTimeout(()=>hit.el.classList.remove('ux-search-highlight'),1600); }); panel.appendChild(b);
    });
    if (!navHits.length && !textHits.length) { const empty=document.createElement('div'); empty.className='search-count'; empty.textContent='Tidak ada kecocokan pada menu atau halaman aktif.'; panel.appendChild(empty); }
    panel.classList.remove('d-none');
}

document.addEventListener('DOMContentLoaded', () => {
    try {
        const savedTheme = localStorage.getItem('atm129_theme');
        if (savedTheme === 'dark' || savedTheme === 'light') document.documentElement.setAttribute('data-bs-theme', savedTheme);
    } catch (_) {}
    const themeIcon = document.querySelector('#themeToggle i');
    if (themeIcon) themeIcon.className = document.documentElement.getAttribute('data-bs-theme') === 'dark' ? 'bi bi-sun-fill' : 'bi bi-moon-stars-fill';
    uxSetConnectionStatus(); uxUpdatePeriodEcho();
    window.addEventListener('online', () => { uxSetConnectionStatus(); uxToast('Koneksi jaringan kembali tersedia. Pastikan data yang tertunda sudah dikonfirmasi server.', 'success'); });
    window.addEventListener('offline', () => { uxSetConnectionStatus(); uxToast('Koneksi terputus. Perubahan belum tentu tersimpan di server.', 'warning', 6000); });
    document.getElementById('globalPeriod')?.addEventListener('change', uxUpdatePeriodEcho);

    document.addEventListener('keydown', e => {
        const tag = (e.target?.tagName || '').toLowerCase();
        const typing = ['input','textarea','select'].includes(tag) || e.target?.isContentEditable;
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openCommandPalette(); }
        if (e.key === 'Escape') {
            const panel=document.getElementById('uxSearchResults'); if(panel) panel.classList.add('d-none');
            const activeModal=document.querySelector('.modal.show'); if(activeModal && window.bootstrap) bootstrap.Modal.getInstance(activeModal)?.hide();
        }
        if (!typing && e.altKey && e.key === '1') showPage('dashboard');
        if (!typing && e.altKey && e.key === '2') showPage('opname');
        if (!typing && e.altKey && e.key === '3') showPage('pusatdata');
        if (!typing && e.altKey && e.key === '4') showPage('analisa');
        if (!typing && e.altKey && e.key === '5') { showPage('arsip'); superApp.fetchUniversalData(); }
    });
    // Jangan menganggap status browser online sebagai bukti server berhasil menyimpan data.
    const originalChangePeriod = superApp.changePeriod;
    superApp.changePeriod = async function() { uxToast('Memuat ulang data untuk periode terpilih…', 'info', 1800); try { const r=await originalChangePeriod.apply(this, arguments); uxUpdatePeriodEcho(); } finally { uxSetConnectionStatus(); } };
});


/* =========================================================
   ATM 129 INTERACTIVE ENGINE (TAHAP 1 - TAHAP 3)
   ========================================================= */

// --- 1. FILTER DEBOUNCE ANALISA AI (Fix triggerFilter) ---
let __analisaFilterTimer = null;
function triggerFilter() {
    clearTimeout(__analisaFilterTimer);
    __analisaFilterTimer = setTimeout(() => {
        pageState.analisaKurang = 1;
        pageState.analisaLebih = 1;
        pageState.analisaSelesai = 1;
        renderSelisihTablesFiltered();
    }, 180);
}

// --- 2. PREVIEW LOCAL IMAGE UNTUK LOGO PENGATURAN (Fix previewLocalImage) ---
function previewLocalImage(inputEl, previewImgId, placeholderTextId) {
    if (!inputEl || !inputEl.files || !inputEl.files[0]) return;
    const file = inputEl.files[0];
    const reader = new FileReader();
    reader.onload = (e) => {
        const img = document.getElementById(previewImgId);
        const txt = document.getElementById(placeholderTextId);
        if (img) { img.src = e.target.result; img.style.display = 'block'; }
        if (txt) txt.style.display = 'none';
    };
    reader.readAsDataURL(file);
}

// --- 3. AUTO-FORMAT RUPIAH (RIBUAN) & KALKULATOR PECAHAN KASET ---
function parseRupiahInput(val) {
    const cleaned = String(val == null ? '' : val).replace(/[^\d-]/g, '');
    const num = parseInt(cleaned, 10);
    return isNaN(num) ? 0 : num;
}

function formatRupiahDigits(val) {
    const num = Math.abs(parseRupiahInput(val));
    if (!num) return '';
    return new Intl.NumberFormat('id-ID').format(num);
}

function handleRupiahInput(inputEl) {
    if (!inputEl) return;
    const raw = inputEl.value.replace(/\D/g, '');
    inputEl.value = raw ? new Intl.NumberFormat('id-ID').format(parseInt(raw, 10)) : '';
}

function calcDenomCounter() {
    const c100 = Math.max(0, parseInt(document.getElementById('denom100')?.value, 10) || 0);
    const c50 = Math.max(0, parseInt(document.getElementById('denom50')?.value, 10) || 0);
    const r100 = Math.max(0, parseInt(document.getElementById('denomRej100')?.value, 10) || 0);
    const r50 = Math.max(0, parseInt(document.getElementById('denomRej50')?.value, 10) || 0);
    const s100 = c100 * 100000, s50 = c50 * 50000, sr100 = r100 * 100000, sr50 = r50 * 50000;
    const total = s100 + s50 + sr100 + sr50;
    const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = formatRp(v); };
    setTxt('denomSub100', s100);
    setTxt('denomSub50', s50);
    setTxt('denomSubRej100', sr100);
    setTxt('denomSubRej50', sr50);
    setTxt('denomGrandTotal', total);
    return total;
}

function applyDenomToFisik() {
    const total = calcDenomCounter();
    const fisikEl = document.getElementById('opFisik');
    if (fisikEl) {
        fisikEl.value = formatRupiahDigits(total);
        calcOpname();
        uxToast(`Total pecahan ${formatRp(total)} diterapkan ke Saldo Fisik.`, 'success', 2600);
    }
}

function toggleOpnameSplitPreview() {
    const panel = document.getElementById('opSplitPreviewPanel');
    if (!panel) return;
    panel.classList.toggle('d-none');
    if (!panel.classList.contains('d-none')) updateOpnameSplitPreview();
}

function updateOpnameSplitPreview() {
    const panel = document.getElementById('opSplitPreviewPanel');
    if (!panel || panel.classList.contains('d-none')) return;
    const atm = (document.getElementById('opAtmId')?.value || '—').toUpperCase();
    const waktu = (document.getElementById('opWaktu')?.value || '—').replace('T', ' ');
    const sSblm = parseRupiahInput(document.getElementById('opSysSebelum')?.value);
    const sTmbh = parseRupiahInput(document.getElementById('opSysTambah')?.value);
    const fisik = parseRupiahInput(document.getElementById('opFisik')?.value);
    const selisih = fisik - sSblm;
    const set = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
    set('splitAtm', atm || '—');
    set('splitWaktu', waktu || '—');
    set('splitSysSblm', formatRp(sSblm));
    set('splitSysTmbh', formatRp(sTmbh));
    set('splitFisik', formatRp(fisik));
    const selEl = document.getElementById('splitSelisih');
    if (selEl) {
        const label = selisih > 0 ? `${formatRp(selisih)} (Lebih)` : selisih < 0 ? `${formatRp(Math.abs(selisih))} (Kurang)` : 'Rp 0 (Balance)';
        selEl.textContent = label;
        selEl.className = 'tabular-nums ' + (selisih > 0 ? 'text-success' : selisih < 0 ? 'text-danger' : 'text-dark');
    }
}

// --- 4. PUSAT DATA: QUICK FILTER CHIPS, SORTING & SIDE-BY-SIDE COMPARE DRAWER ---
window.__dmActiveChip = 'ALL';
window.__dmSort = { col: 'tanggal', dir: 'desc' };

function setMasterChip(chip) {
    window.__dmActiveChip = chip || 'ALL';
    document.querySelectorAll('#dmQuickChips .filter-chip').forEach(btn => {
        btn.classList.toggle('active', btn.getAttribute('data-chip') === window.__dmActiveChip);
    });
    pageState.master = 1;
    renderDataMaster();
}

function sortDataMaster(col) {
    if (window.__dmSort.col === col) {
        window.__dmSort.dir = window.__dmSort.dir === 'asc' ? 'desc' : 'asc';
    } else {
        window.__dmSort = { col, dir: col === 'nominal' || col === 'tanggal' ? 'desc' : 'asc' };
    }
    document.querySelectorAll('#data-master .sortable-th').forEach(th => {
        const isCurrent = th.getAttribute('data-sort') === col;
        th.classList.toggle('is-sorted', isCurrent);
        const ic = th.querySelector('.sort-icon');
        if (ic) {
            ic.className = isCurrent
                ? (window.__dmSort.dir === 'asc' ? 'bi bi-sort-up sort-icon' : 'bi bi-sort-down sort-icon')
                : 'bi bi-arrow-down-up sort-icon';
        }
    });
    pageState.master = 1;
    renderDataMaster();
}

function openTxCompareDrawer(encodedItem) {
    let item;
    try { item = JSON.parse(decodeURIComponent(encodedItem)); } catch (_) { return; }
    const esc = s => String(s == null ? '—' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const atmKey = String(item.atm || '').trim().toUpperCase();
    const resiKey = String(item.resi || '').trim();
    const glRow = (databaseData.gl || []).find(r => String(r[2] || '').trim().toUpperCase() === atmKey && String(r[3] || '').trim() === resiKey);
    const ejRow = (databaseData.ej || []).find(r => String(r[2] || '').trim().toUpperCase() === atmKey && String(r[3] || '').trim() === resiKey);
    const selRow = (globalSelisihData || []).find(r => String(r[1] || '').trim().toUpperCase() === atmKey && String(r[2] || '').trim() === resiKey);

    const sub = document.getElementById('txCompareSubtitle');
    if (sub) sub.textContent = `${atmKey} · Resi ${resiKey} · ${item.tanggal}`;

    const glHtml = glRow
        ? `<div class="compare-card is-gl">
            <div class="d-flex justify-content-between align-items-center mb-2"><span class="badge bg-primary rounded-pill">DATA GL (SISTEM)</span><i class="bi bi-check-circle-fill text-primary"></i></div>
            <div class="compare-kv"><span>Tanggal</span><strong>${esc(String(glRow[1]).substring(0,10))}</strong></div>
            <div class="compare-kv"><span>Mesin</span><strong>${esc(glRow[2])}</strong></div>
            <div class="compare-kv"><span>No. Resi</span><strong>${esc(glRow[3])}</strong></div>
            <div class="compare-kv"><span>Nominal</span><strong class="text-primary">${formatRp(glRow[4])}</strong></div>
            <div class="compare-kv"><span>Jenis</span><strong>${esc(glRow[5])}</strong></div>
            <div class="compare-kv"><span>Referensi</span><strong>${esc(glRow[6] || '-')}</strong></div>
          </div>`
        : `<div class="compare-card is-gl is-missing">
            <span class="badge bg-secondary rounded-pill mb-2">DATA GL (SISTEM)</span>
            <p class="small text-muted mb-0">Transaksi dengan resi <b>${esc(resiKey)}</b> tidak ditemukan pada mutasi GL periode aktif.</p>
          </div>`;

    const ejHtml = ejRow
        ? `<div class="compare-card is-ej">
            <div class="d-flex justify-content-between align-items-center mb-2"><span class="badge bg-success rounded-pill">DATA EJ (MESIN)</span><i class="bi bi-receipt text-success"></i></div>
            <div class="compare-kv"><span>Tanggal</span><strong>${esc(String(ejRow[1]).substring(0,10))}</strong></div>
            <div class="compare-kv"><span>Mesin</span><strong>${esc(ejRow[2])}</strong></div>
            <div class="compare-kv"><span>No. Resi</span><strong>${esc(ejRow[3])}</strong></div>
            <div class="compare-kv"><span>Nominal</span><strong class="text-success">${formatRp(ejRow[4])}</strong></div>
            <div class="compare-kv"><span>Status EJ</span><strong>${esc(ejRow[5])}</strong></div>
          </div>`
        : `<div class="compare-card is-ej is-missing">
            <span class="badge bg-secondary rounded-pill mb-2">DATA EJ (MESIN)</span>
            <p class="small text-muted mb-0">Transaksi dengan resi <b>${esc(resiKey)}</b> tidak ditemukan pada jurnal EJ periode aktif.</p>
          </div>`;

    const needsVerify = ejRow && /PERLU VERIFIKASI/i.test(String(ejRow[5] || ''));
    const statusBanner = selRow
        ? `<div class="alert alert-danger rounded-4 mt-3 mb-3 small"><b><i class="bi bi-exclamation-triangle-fill me-1"></i> Tercatat sebagai ${esc(selRow[4])}:</b> ${formatRp(selRow[3])} · Status: <b>${esc(selRow[5])}</b></div>`
        : (glRow && ejRow ? `<div class="alert alert-success rounded-4 mt-3 mb-3 small"><i class="bi bi-shield-check me-1"></i> <b>GL & EJ ditemukan berpasangan.</b> Nominal GL: ${formatRp(glRow[4])} vs EJ: ${formatRp(ejRow[4])}.</div>`
        : `<div class="alert alert-warning rounded-4 mt-3 mb-3 small"><i class="bi bi-info-circle me-1"></i> Hanya satu sisi data yang ditemukan pada periode ini.</div>`);

    let actionsHtml = '<div class="d-grid gap-2 mt-3">';
    if (needsVerify) {
        actionsHtml += `<button class="btn btn-warning rounded-pill fw-bold" onclick="bootstrap.Offcanvas.getInstance(document.getElementById('txCompareOffcanvas'))?.hide(); openTransactionVerification('${encodedItem}')"><i class="bi bi-clipboard-check me-1"></i> Verifikasi Transaksi Ini</button>`;
    }
    if (selRow && String(selRow[5]).toLowerCase() === 'belum') {
        const rawSel = encodeURIComponent(JSON.stringify(selRow));
        actionsHtml += `<button class="btn btn-success rounded-pill fw-bold" onclick="bootstrap.Offcanvas.getInstance(document.getElementById('txCompareOffcanvas'))?.hide(); openResolveModal('${rawSel}')"><i class="bi bi-check2-circle me-1"></i> Selesaikan Kasus Selisih</button>`;
    }
    actionsHtml += '</div>';

    const body = document.getElementById('txCompareBody');
    if (body) body.innerHTML = `<div class="compare-grid">${glHtml}${ejHtml}</div>${statusBanner}${actionsHtml}`;
    const offcanvasEl = document.getElementById('txCompareOffcanvas');
    if (offcanvasEl && typeof bootstrap !== 'undefined') bootstrap.Offcanvas.getOrCreateInstance(offcanvasEl).show();
}

// --- 5. ANALISA AI: AI MATCH POPOVER & BATCH SELECTION / CSV EXPORT ---
window.__analisaSelectedKeys = new Set();

function showAiMatchDetail(encodedInfo, rawStr, encodedSaran) {
    let info;
    try { info = JSON.parse(decodeURIComponent(encodedInfo)); } catch (_) { return; }
    Swal.fire({
        title: 'Rekomendasi Kompensasi AI',
        icon: 'info',
        html: `<div class="text-start small">
            <p class="mb-2">Sistem menemukan <b>B/A Opname Fisik</b> yang cocok untuk menutup selisih ini:</p>
            <div class="border rounded-3 p-3 bg-light mb-2">
                <div class="d-flex justify-content-between py-1"><span>Tanggal B/A Opname</span><b>${info.tgl}</b></div>
                <div class="d-flex justify-content-between py-1"><span>ID Mesin ATM</span><b>${info.atm}</b></div>
                <div class="d-flex justify-content-between py-1"><span>Total Selisih Fisik B/A</span><b>${formatRp(info.totalFisik)}</b></div>
                <div class="d-flex justify-content-between py-1"><span>Sudah Terpakai</span><b>${formatRp(info.terpakai)}</b></div>
                <div class="d-flex justify-content-between py-1 border-top mt-1 pt-2"><span>Sisa Kuota Tersedia</span><b class="text-success">${formatRp(info.sisa)}</b></div>
                <div class="d-flex justify-content-between py-1"><span>Nominal Kasus Ini</span><b class="text-primary">${formatRp(info.nominalKasus)}</b></div>
            </div>
        </div>`,
        showCancelButton: true,
        confirmButtonText: 'Gunakan & Selesaikan',
        cancelButtonText: 'Tutup',
        confirmButtonColor: '#198754'
    }).then(res => {
        if (res.isConfirmed) openResolveModal(rawStr, encodedSaran);
    });
}

function toggleAnalisaRow(key, checked) {
    if (checked) window.__analisaSelectedKeys.add(key);
    else window.__analisaSelectedKeys.delete(key);
    updateAnalisaBatchBar();
}

function toggleSelectAllAnalisa(tabName, checked) {
    const map = { kurang: 'analisaKurang', lebih: 'analisaLebih', selesai: 'analisaSelesai' };
    const pageKey = map[tabName];
    document.querySelectorAll(`.analisa-row-check[data-tab="${pageKey}"]`).forEach(cb => {
        cb.checked = checked;
        const k = cb.getAttribute('data-key');
        if (checked) window.__analisaSelectedKeys.add(k);
        else window.__analisaSelectedKeys.delete(k);
    });
    updateAnalisaBatchBar();
}

function clearAnalisaSelection() {
    window.__analisaSelectedKeys.clear();
    document.querySelectorAll('.analisa-row-check, #checkAllKurang, #checkAllLebih, #checkAllSelesai').forEach(cb => { cb.checked = false; });
    updateAnalisaBatchBar();
}

function updateAnalisaBatchBar() {
    const bar = document.getElementById('analisaBatchBar');
    const countEl = document.getElementById('analisaBatchCount');
    if (!bar || !countEl) return;
    const count = window.__analisaSelectedKeys.size;
    bar.classList.toggle('d-none', count === 0);
    countEl.textContent = `${count} dipilih`;
}

function downloadCSVFile(filename, headers, rows) {
    const csvEscape = v => {
        const s = String(v == null ? '' : v).replace(/\r?\n/g, ' ');
        return /[",;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [headers.map(csvEscape).join(','), ...rows.map(r => r.map(csvEscape).join(','))];
    const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportSelectedAnalisaCSV() {
    if (!window.__analisaSelectedKeys.size) return uxToast('Pilih minimal satu kasus terlebih dahulu.', 'warning');
    const selectedRows = (globalSelisihData || []).filter(row => {
        const key = `${String(row[0] || '').substring(0,10)}|${String(row[1]).trim()}|${String(row[2]).trim()}`;
        return window.__analisaSelectedKeys.has(key);
    });
    const rows = selectedRows.map(r => [
        String(r[0] || '').substring(0,10), r[1], r[2], r[3], r[4], r[5], String(r[6] || '').split('|||')[0].trim()
    ]);
    downloadCSVFile(`Selisih_Terpilih_${getActivePeriod()}.csv`, ['Tanggal','ID Mesin','No Resi','Nominal','Jenis Selisih','Status','Keterangan'], rows);
    uxToast(`${rows.length} kasus terpilih berhasil diekspor ke CSV.`, 'success');
}

function exportArsipCSV() {
    const raw = (universalDataCache && universalDataCache.selisih) ? universalDataCache.selisih : [];
    if (!raw.length) return uxToast('Belum ada data arsip. Klik Tarik Data Cloud terlebih dahulu.', 'warning');
    const term = (document.getElementById('arsipCari')?.value || '').toLowerCase();
    const stat = document.getElementById('arsipStatus')?.value || '';
    const tgl = document.getElementById('arsipTgl')?.value || '';
    const filtered = raw.filter(r => {
        let m = true;
        if (term) m = m && (String(r[1]).toLowerCase().includes(term) || String(r[2]).toLowerCase().includes(term));
        if (tgl) m = m && String(r[0]).substring(0,10) === tgl;
        if (stat) {
            const isSelesai = String(r[5]).toLowerCase() !== 'belum';
            if (stat === 'selesai' && !isSelesai) m = false;
            if (stat === 'belum' && isSelesai) m = false;
        }
        return m;
    });
    const rows = filtered.map(r => [
        String(r[0] || '').substring(0,10), r[1], r[2], r[3], r[4], r[5], String(r[6] || '').split('|||')[0].trim()
    ]);
    downloadCSVFile(`Arsip_Universal_ATM129.csv`, ['Tanggal','ID Mesin','No Resi','Nominal','Jenis Selisih','Status','Keterangan'], rows);
    uxToast(`${rows.length} baris arsip berhasil diekspor ke CSV.`, 'success');
}

function exportLaporanCSV() {
    const tbody = document.getElementById('lap_tbody');
    if (!tbody || !tbody.rows.length) return uxToast('Data laporan buku besar belum tersedia.', 'warning');
    const headers = ['No','Tanggal','No Referensi','ID ATM','Kredit','Debet','Saldo','Keterangan','Saldo Dalam Pencarian','Saldo Off Us'];
    const rows = Array.from(tbody.rows).map(tr => Array.from(tr.cells).map(td => td.innerText.trim()));
    downloadCSVFile(`Laporan_Buku_Besar_ATM129_${getActivePeriod()}.csv`, headers, rows);
    uxToast('Laporan Buku Besar berhasil diekspor ke CSV.', 'success');
}

function resolveFromAuditTrail(rawStr) {
    const modalEl = document.getElementById('jejakModal');
    if (modalEl && typeof bootstrap !== 'undefined') bootstrap.Modal.getInstance(modalEl)?.hide();
    setTimeout(() => openResolveModal(rawStr), 220);
}

// --- 6. DRILL-DOWN ALL-TIME CENTER (BULAN & ATM) ---
function drillDownPeriod(mmyyyy) {
    if (!/^\d{6}$/.test(String(mmyyyy || ''))) return;
    const mm = mmyyyy.slice(0, 2);
    const yyyy = mmyyyy.slice(2, 6);
    const input = document.getElementById('globalPeriod');
    if (input) {
        input.value = `${yyyy}-${mm}`;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        uxToast(`Berpindah ke periode ${mm}/${yyyy}…`, 'info', 2200);
    }
}

function drillDownAtm(atmId) {
    if (!atmId) return;
    const filterAtm = document.getElementById('filterAtmAn');
    if (filterAtm) filterAtm.value = atmId;
    showPage('analisa');
    triggerFilter();
    uxToast(`Menampilkan kasus untuk mesin ${atmId}.`, 'info', 2500);
}

// --- 7. COMMAND PALETTE INTERAKTIF (Ctrl+K) ---
let __cmdSelectedIndex = 0;
let __cmdFlatItems = [];

function openCommandPalette() {
    const modalEl = document.getElementById('commandPaletteModal');
    if (!modalEl || typeof bootstrap === 'undefined') return;
    const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
    modal.show();
    setTimeout(() => {
        const inp = document.getElementById('cmdPaletteInput');
        if (inp) { inp.value = ''; inp.focus(); renderCommandPalette(''); }
    }, 150);
}

function renderCommandPalette(query) {
    const listEl = document.getElementById('cmdPaletteResults');
    if (!listEl) return;
    const q = String(query || '').trim().toLowerCase();
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

    const navActions = [
        { group: 'Navigasi & Aksi Cepat', icon: 'bi-grid-1x2-fill text-primary', title: 'Buka Dasbor Utama', sub: 'Ringkasan all-time, eksekutif & kalender pintar', kw: 'dasbor dashboard beranda kalender', run: () => showPage('dashboard') },
        { group: 'Navigasi & Aksi Cepat', icon: 'bi-calendar-range-fill text-info', title: 'Buka Kalender Pintar', sub: 'Pantauan harian GL, EJ & selisih', kw: 'kalender calendar harian', run: () => showPage('kalender') },
        { group: 'Navigasi & Aksi Cepat', icon: 'bi-safe-fill text-danger', title: 'Buka Opname Kas Fisik', sub: 'Input opname, pecahan kaset & B/A fisik', kw: 'opname fisik kas kaset pecahan', run: () => showPage('opname') },
        { group: 'Navigasi & Aksi Cepat', icon: 'bi-cloud-arrow-up-fill text-primary', title: 'Upload File GL / EJ', sub: 'Unggah file mentah GL dan jurnal mesin EJ', kw: 'upload unggah gl ej pusat data', run: () => showPage('upload') },
        { group: 'Navigasi & Aksi Cepat', icon: 'bi-database-fill text-success', title: 'Buka Database Master', sub: 'Cari, filter cepat & bandingkan GL vs EJ', kw: 'database master data transaksi', run: () => showPage('datamaster') },
        { group: 'Navigasi & Aksi Cepat', icon: 'bi-lightning-charge-fill text-warning', title: 'Jalankan Analisa AI', sub: 'Cocokkan GL & EJ lintas bulan sekarang', kw: 'analisa ai jalankan pencocokan selisih', run: () => { showPage('analisa'); setTimeout(() => triggerAnalysis(), 200); } },
        { group: 'Navigasi & Aksi Cepat', icon: 'bi-archive-fill text-dark', title: 'Buka Arsip Universal', sub: 'Audit trail seluruh kasus & export CSV', kw: 'arsip audit trail riwayat', run: () => { showPage('arsip'); superApp.fetchUniversalData(); } },
        { group: 'Navigasi & Aksi Cepat', icon: 'bi-file-earmark-bar-graph text-danger', title: 'Cetak Rekap Pipeline Bulanan', sub: 'Generator laporan pipeline landscape', kw: 'cetak laporan pipeline pdf rekap', run: () => bukaGeneratorPipeline() },
        { group: 'Navigasi & Aksi Cepat', icon: 'bi-journal-bookmark-fill text-success', title: 'Buka Laporan Buku Besar', sub: 'Rekening gantung & export CSV', kw: 'cetak buku besar laporan rekening gantung', run: () => superApp.bukaLaporanModal() },
        { group: 'Navigasi & Aksi Cepat', icon: 'bi-gear-fill text-secondary', title: 'Pengaturan Sistem & Kop Surat', sub: 'Atur cabang, pejabat, rekening & logo', kw: 'pengaturan setting config logo kop surat', run: () => new bootstrap.Modal(document.getElementById('modal-system-settings')).show() }
    ];

    const matchedNav = navActions.filter(a => !q || `${a.title} ${a.sub} ${a.kw}`.toLowerCase().includes(q));
    const matchedData = [];

    if (q.length >= 2) {
        (globalSelisihData || []).forEach(r => {
            if (matchedData.length >= 6) return;
            const hay = `${r[0]} ${r[1]} ${r[2]} ${r[3]} ${r[4]} ${r[5]}`.toLowerCase();
            if (hay.includes(q)) {
                const rawStr = encodeURIComponent(JSON.stringify(r));
                matchedData.push({
                    group: 'Kasus Selisih (Periode Aktif)',
                    icon: 'bi-exclamation-triangle-fill text-danger',
                    title: `${r[1]} · Resi ${r[2]} · ${formatRp(r[3])}`,
                    sub: `${String(r[0]).substring(0,10)} · ${r[4]} (${r[5]})`,
                    run: () => { showPage('analisa'); setTimeout(() => showDetailPopup(rawStr), 150); }
                });
            }
        });
        const combined = [
            ...(databaseData.gl || []).map(r => ({ sumber: 'GL', tanggal: String(r[1]).substring(0,10), atm: r[2], resi: r[3], nominal: r[4], ket: r[5] })),
            ...(databaseData.ej || []).map(r => ({ sumber: 'EJ', tanggal: String(r[1]).substring(0,10), atm: r[2], resi: r[3], nominal: r[4], ket: `Status: ${r[5]}` }))
        ];
        for (const item of combined) {
            if (matchedData.length >= 12) break;
            if (`${item.atm} ${item.resi} ${item.tanggal} ${item.nominal}`.toLowerCase().includes(q)) {
                const enc = encodeURIComponent(JSON.stringify(item));
                matchedData.push({
                    group: 'Transaksi GL / EJ (Periode Aktif)',
                    icon: item.sumber === 'GL' ? 'bi-file-earmark-text text-primary' : 'bi-receipt text-success',
                    title: `[${item.sumber}] ${item.atm} · Resi ${item.resi}`,
                    sub: `${item.tanggal} · ${formatRp(item.nominal)} · ${item.ket}`,
                    run: () => openTxCompareDrawer(enc)
                });
            }
        }
    }

    __cmdFlatItems = [...matchedNav, ...matchedData];
    __cmdSelectedIndex = 0;

    if (!__cmdFlatItems.length) {
        listEl.innerHTML = `<div class="text-center py-4 text-muted small"><i class="bi bi-search fs-4 d-block mb-1"></i>Tidak ada hasil untuk "<b>${esc(q)}</b>".</div>`;
        return;
    }

    let html = '';
    let lastGroup = '';
    __cmdFlatItems.forEach((item, idx) => {
        if (item.group !== lastGroup) {
            html += `<div class="cmd-group-label">${esc(item.group)}</div>`;
            lastGroup = item.group;
        }
        html += `<button type="button" class="cmd-item ${idx === 0 ? 'is-active' : ''}" data-cmd-idx="${idx}" onclick="executeCommandPaletteItem(${idx})">
            <span class="d-flex align-items-center gap-2"><i class="bi ${item.icon} fs-6"></i><span><strong>${esc(item.title)}</strong><span class="cmd-item-sub">${esc(item.sub)}</span></span></span>
            <i class="bi bi-arrow-return-left text-muted small"></i>
        </button>`;
    });
    listEl.innerHTML = html;
}

function executeCommandPaletteItem(idx) {
    const item = __cmdFlatItems[idx];
    if (!item) return;
    const modalEl = document.getElementById('commandPaletteModal');
    if (modalEl && typeof bootstrap !== 'undefined') bootstrap.Modal.getInstance(modalEl)?.hide();
    setTimeout(() => item.run(), 120);
}

// --- 8. EVENT LISTENERS GLOBAL (HASH HISTORY & COMMAND PALETTE KEYBOARD) ---
document.addEventListener('DOMContentLoaded', () => {
    const cmdInput = document.getElementById('cmdPaletteInput');
    if (cmdInput) {
        cmdInput.addEventListener('input', e => renderCommandPalette(e.target.value));
        cmdInput.addEventListener('keydown', e => {
            if (!__cmdFlatItems.length) return;
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                __cmdSelectedIndex = (__cmdSelectedIndex + 1) % __cmdFlatItems.length;
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                __cmdSelectedIndex = (__cmdSelectedIndex - 1 + __cmdFlatItems.length) % __cmdFlatItems.length;
            } else if (e.key === 'Enter') {
                e.preventDefault();
                executeCommandPaletteItem(__cmdSelectedIndex);
                return;
            } else return;
            document.querySelectorAll('#cmdPaletteResults .cmd-item').forEach((el, i) => {
                el.classList.toggle('is-active', i === __cmdSelectedIndex);
                if (i === __cmdSelectedIndex) el.scrollIntoView({ block: 'nearest' });
            });
        });
    }

    // Update live split-preview saat identitas/waktu Opname berubah
    ['opAtmId', 'opWaktu', 'opSecurityName'].forEach(id => {
        document.getElementById(id)?.addEventListener('input', updateOpnameSplitPreview);
    });

    // Pulihkan halaman dari URL Hash saat pertama kali dibuka
    const initialHash = (window.location.hash || '').replace('#', '').trim();
    if (initialHash && ['dashboard','opname','pusatdata','analisa','arsip'].includes(initialHash)) {
        window.__atm129SkipHashSync = true;
        showPage(initialHash);
        if (initialHash === 'arsip' && window.superApp) superApp.fetchUniversalData();
        window.__atm129SkipHashSync = false;
    }

    window.addEventListener('popstate', () => {
        const h = (window.location.hash || '#dashboard').replace('#', '').trim();
        if (['dashboard','opname','pusatdata','analisa','arsip'].includes(h)) {
            window.__atm129SkipHashSync = true;
            showPage(h);
            window.__atm129SkipHashSync = false;
        }
    });
});


// --- 9. ONE-CLICK COPY & RESET FILTER HANDLERS ---
function copyQuickText(text, label = 'Teks') {
    const val = String(text || '').trim();
    if (!val) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(val).then(() => uxToast(`${label} "${val}" disalin.`, 'success', 2000)).catch(() => fallbackCopyText(val, label));
    } else {
        fallbackCopyText(val, label);
    }
}
function fallbackCopyText(val, label) {
    const ta = document.createElement('textarea');
    ta.value = val; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); uxToast(`${label} "${val}" disalin.`, 'success', 2000); } catch (_) {}
    document.body.removeChild(ta);
}
function resetMasterFilters() {
    ['filterStart', 'filterResiDm', 'filterAtmDm', 'filterNominalDm'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
    setMasterChip('ALL');
    uxToast('Filter Database Master direset.', 'info', 1800);
}
function resetAnalisaFilters() {
    ['filterResiAn', 'filterAtmAn', 'filterNominalAn'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
    const s = document.getElementById('sortDateAn'); if (s) s.value = 'desc';
    triggerFilter();
    uxToast('Filter Analisa AI direset.', 'info', 1800);
}
function resetOpnameFilters() {
    ['filterAtmOp', 'filterTglOp'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
    const s = document.getElementById('sortWaktuOp'); if (s) s.value = 'desc';
    changePage('opname', 1); renderOpnameTable();
    uxToast('Filter Opname direset.', 'info', 1800);
}
function resetArsipFilters() {
    ['arsipCari', 'arsipTgl', 'arsipStatus'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
    changePage('arsipPage', 1); superApp.renderArsip();
    uxToast('Filter Arsip direset.', 'info', 1800);
}


// --- 10. DAKOPEN TOP PROGRESS BAR & SHIMMER SKELETON ---
let __dakopenActiveReqs = 0;
let __dakopenBarTimer = null;

function dakopenProgressStart() {
    __dakopenActiveReqs++;
    const bar = document.getElementById('dakopenTopProgress');
    if (!bar) return;
    clearTimeout(__dakopenBarTimer);
    bar.classList.add('is-active');
    if (parseFloat(bar.style.width || '0') < 25) bar.style.width = '35%';
    __dakopenBarTimer = setTimeout(() => {
        if (__dakopenActiveReqs > 0) bar.style.width = '78%';
    }, 350);
}

function dakopenProgressDone() {
    __dakopenActiveReqs = Math.max(0, __dakopenActiveReqs - 1);
    if (__dakopenActiveReqs > 0) return;
    const bar = document.getElementById('dakopenTopProgress');
    if (!bar) return;
    clearTimeout(__dakopenBarTimer);
    bar.style.width = '100%';
    __dakopenBarTimer = setTimeout(() => {
        bar.classList.remove('is-active');
        setTimeout(() => { if (__dakopenActiveReqs === 0) bar.style.width = '0%'; }, 260);
    }, 220);
}

function renderSkeletonRows(cols = 6, rows = 4) {
    return Array.from({ length: rows }, () =>
        `<tr>${Array.from({ length: cols }, (_, i) => `<td><div class="skeleton-line" style="width:${i === 0 ? 55 : (65 + (i * 7) % 30)}%"></div></td>`).join('')}</tr>`
    ).join('');
}

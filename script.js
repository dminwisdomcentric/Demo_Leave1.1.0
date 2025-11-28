// =========================
// Global variables & Config
// =========================
let currentPage = 'home';
let isHRLoggedIn = false;
let isManagerLoggedIn = false;
let managerAbortCtrl = null;  // ✅ สำหรับยกเลิก fetch
let isLoadingManager = false; // ✅ ป้องกันการโหลดซ้ำ
let leaveData = [];
let otpVerified = false;
let otpTimer = null;
let currentOtp = '';
let isSubmitting = false;

// Google Apps Script URL
const SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbwXetHaliomct0rlFdxNGenwD0Po9i51oKzZE_oYWaMTbaPvceEUvCf8yt0KNoAkiexww/exec';
const SCRIPT_URL_FOR_FETCH = 'https://script.google.com/macros/s/AKfycbxpY3tPMiLDcEFY2h0J9k-cXSO1LC-BZlkOi4J8FxX2NyEXaHslynm3PeqgX1t-dgKe/exec';



// =========================
// Network helpers
// =========================
function checkNetworkConnection() {
  return navigator.onLine;
}
window.addEventListener('online', () => console.log('Network connection restored'));
window.addEventListener('offline', () => {
  console.log('Network connection lost');
  alert('การเชื่อมต่ออินเทอร์เน็ตขาดหาย กรุณาตรวจสอบการเชื่อมต่อและลองใหม่อีกครั้ง');
});

// =========================
// DOM elements
// =========================
const homeBtn = document.getElementById('homeBtn');
const statusBtn = document.getElementById('statusBtn');
const hrBtn = document.getElementById('hrBtn');
const managerBtn = document.getElementById('managerBtn');
const homePage = document.getElementById('homePage');
const statusPage = document.getElementById('statusPage');
const hrLoginPage = document.getElementById('hrLoginPage');
const hrDashboard = document.getElementById('hrDashboard');
const leaveForm = document.getElementById('leaveForm');
const successModal = document.getElementById('successModal');

// =========================
/** Navigation */
// =========================
homeBtn.addEventListener('click', () => showPage('home'));
statusBtn.addEventListener('click', () => showPage('status'));
hrBtn.addEventListener('click', () => showPage('hrLogin'));
managerBtn.addEventListener('click', () => {
  showPage('managerLogin'); // บังคับเข้า login เสมอ
});


function showPage(page) {
  // 👉 ยกเลิก fetch ค้างของ Manager ที่ค้างอยู่ (ถ้ามี) ก่อนสลับหน้า
  if (managerAbortCtrl) { 
    try { 
      managerAbortCtrl.abort(); 
      console.debug('Aborted previous manager fetch');
    } catch(e) {
      console.debug('Abort error:', e);
    } 
    managerAbortCtrl = null; 
  }
  
  // รีเซ็ตสถานะการโหลด
  isLoadingManager = false;

  homePage.classList.add('hidden');
  statusPage.classList.add('hidden');
  hrLoginPage.classList.add('hidden');
  hrDashboard.classList.add('hidden');
  document.getElementById('managerLoginPage').classList.add('hidden');
  document.getElementById('managerDashboard').classList.add('hidden');

  switch (page) {
    case 'home':
      homePage.classList.remove('hidden');
      break;
    case 'status':
      statusPage.classList.remove('hidden');
      break;
    case 'hrLogin':
      if (isHRLoggedIn) { hrDashboard.classList.remove('hidden'); loadHRData(); }
      else { hrLoginPage.classList.remove('hidden'); }
      break;
    case 'managerLogin': {
  document.getElementById('managerLoginPage').classList.remove('hidden');
  break;
}
    case 'managerDashboard':
      document.getElementById('managerDashboard').classList.remove('hidden');
      // 👉 เข้าหน้า Manager เมื่อไร ให้รีโหลดข้อมูลเสมอ (กันหน้าค้าง/ข้อมูลเก่า)
      loadManagerData();
      break;
  }
  currentPage = page;
}


// =========================
/** OTP flow */
// =========================
async function sendOTP() {
  if (!checkNetworkConnection()) {
    alert('ไม่มีการเชื่อมต่ออินเทอร์เน็ต กรุณาตรวจสอบการเชื่อมต่อและลองใหม่อีกครั้ง');
    return;
  }

  const email = document.getElementById('email').value.trim();
  const submitBtn = document.getElementById('submitBtn');
  const submitText = document.getElementById('submitText');
  const submitLoading = document.getElementById('submitLoading');

  submitBtn.disabled = true;
  submitText.textContent = 'กำลังส่ง OTP...';
  submitLoading.classList.remove('hidden');

  try {
    currentOtp = Math.floor(100000 + Math.random() * 900000).toString();

    const formData = new FormData();
    formData.append('action', 'sendOTP');
    formData.append('email', email);
    formData.append('otp', currentOtp);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 30000);

    const response = await fetch(SCRIPT_URL, {
      method: 'POST',
      body: formData,
      signal: controller.signal
    });

    clearTimeout(timeoutId);

    if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);

    const result = await response.json();
    if (result.success) {
      showOTPPopup();
      startOtpPopupTimer();
    } else {
      throw new Error(result.message || 'ไม่สามารถส่ง OTP ได้');
    }
  } catch (error) {
    console.error('Send OTP error:', error);
    let msg = 'เกิดข้อผิดพลาดในการส่ง OTP';
    if (error.name === 'AbortError') msg = 'การส่ง OTP ใช้เวลานานเกินไป กรุณาลองใหม่อีกครั้ง';
    else if (error.message) msg += ': ' + error.message;
    alert(msg);
  } finally {
    submitBtn.disabled = false;
    submitText.textContent = 'ยื่นคำร้อง';
    submitLoading.classList.add('hidden');
  }
}

function showOTPPopup() {
  const popup = document.getElementById('otpPopup');
  popup.classList.remove('hidden');
  popup.classList.add('flex');
  document.getElementById('otpPopupInput').focus();
}

function hideOTPPopup() {
  const popup = document.getElementById('otpPopup');
  popup.classList.add('hidden');
  popup.classList.remove('flex');
  document.getElementById('otpPopupInput').value = '';
  if (otpTimer) clearInterval(otpTimer);
}

function startOtpPopupTimer() {
  let timeLeft = 300; // 5 minutes
  const timerElement = document.getElementById('otpPopupTimer');

  otpTimer = setInterval(() => {
    const minutes = Math.floor(timeLeft / 60);
    const seconds = timeLeft % 60;
    timerElement.textContent = `รหัส OTP จะหมดอายุใน ${minutes}:${seconds
      .toString()
      .padStart(2, '0')}`;
    if (timeLeft <= 0) {
      clearInterval(otpTimer);
      currentOtp = '';
      timerElement.textContent = 'รหัส OTP หมดอายุแล้ว กรุณาส่งใหม่';
    }
    timeLeft--;
  }, 1000);
}

document.getElementById('verifyOtpPopupBtn').addEventListener('click', async () => {
  const inputOtp = document.getElementById('otpPopupInput').value.trim();
  const verifyBtn = document.getElementById('verifyOtpPopupBtn');

  if (verifyBtn.disabled) return;
  if (!inputOtp) { alert('กรุณาใส่รหัส OTP'); return; }
  if (inputOtp.length !== 6) { alert('รหัส OTP ต้องมี 6 หลัก'); return; }

  verifyBtn.disabled = true;
  verifyBtn.textContent = 'กำลังตรวจสอบ...';

  try {
    if (inputOtp === currentOtp && currentOtp !== '') {
      otpVerified = true;
      hideOTPPopup();
      await submitLeaveRequest();
    } else {
      alert('รหัส OTP ไม่ถูกต้อง กรุณาลองใหม่อีกครั้ง');
      document.getElementById('otpPopupInput').value = '';
      document.getElementById('otpPopupInput').focus();
    }
  } catch (e) {
    console.error('OTP verification error:', e);
    alert('เกิดข้อผิดพลาดในการตรวจสอบ OTP');
  } finally {
    verifyBtn.disabled = false;
    verifyBtn.textContent = 'ยืนยัน';
  }
});


document.getElementById('resendOtpPopupBtn').addEventListener('click', async () => {
  const resendBtn = document.getElementById('resendOtpPopupBtn');
  if (resendBtn.disabled) return;

  resendBtn.disabled = true;
  resendBtn.textContent = 'กำลังส่ง...';
  try {
    await sendOTP();
  } finally {
    setTimeout(() => {
      resendBtn.disabled = false;
      resendBtn.textContent = 'ส่งใหม่';
    }, 3000);
  }
});

document.getElementById('closeOtpPopup').addEventListener('click', hideOTPPopup);

// =========================
/** Leave form submit */
// =========================
leaveForm.addEventListener('submit', async (e) => {
  e.preventDefault();

  const submitBtn = document.getElementById('submitBtn');
  if (submitBtn.disabled) return;

  const requiredFields = ['employeeId', 'fullName', 'startDate', 'endDate', 'leaveType', 'email'];
  const missing = requiredFields.filter(id => !document.getElementById(id).value.trim());
  if (missing.length) { alert('กรุณากรอกข้อมูลให้ครบถ้วน'); return; }

  const email = document.getElementById('email').value.trim();
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email)) { alert('กรุณาใส่อีเมลที่ถูกต้อง'); return; }

  const startDate = new Date(document.getElementById('startDate').value);
  const endDate = new Date(document.getElementById('endDate').value);
  if (startDate > endDate) { alert('วันที่เริ่มลาต้องไม่เกินวันที่สิ้นสุดการลา'); return; }

  await sendOTP();
});

async function submitLeaveRequest() {
  if (!checkNetworkConnection()) {
    alert('ไม่มีการเชื่อมต่ออินเทอร์เน็ต กรุณาตรวจสอบการเชื่อมต่อและลองใหม่อีกครั้ง');
    return;
  }
  if (isSubmitting) return;

  const submitBtn = document.getElementById('submitBtn');
  const submitText = document.getElementById('submitText');
  const submitLoading = document.getElementById('submitLoading');
  const uploadProgress = document.getElementById('uploadProgress');
  const progressBar = document.getElementById('progressBar');
  const progressText = document.getElementById('progressText');

  isSubmitting = true;
  submitBtn.disabled = true;
  submitText.textContent = 'กำลังส่งคำร้อง...';
  submitLoading.classList.remove('hidden');

  let maxRetries = 3;
  let retry = 0;

  while (retry < maxRetries) {
    try {
      // 1) Upload image (optional)
      let imageUrls = [];
      const imageFiles = Array.from(document.getElementById('imageFile')?.files || []);

      if (imageFiles.length > 0) {
        uploadProgress.classList.remove('hidden');
        progressText.textContent = `กำลังอัปโหลดรูปภาพ ${imageFiles.length} ไฟล์...`;

        for (let i = 0; i < imageFiles.length; i++) {
          const file = imageFiles[i];
          if (file.size > 10 * 1024 * 1024) {
            alert(`ไฟล์ ${file.name} ใหญ่เกินไป (จำกัด 10MB)`); 
            uploadProgress.classList.add('hidden');
            isSubmitting = false;
            submitBtn.disabled = false;
            submitText.textContent = 'ยื่นคำร้อง';
            submitLoading.classList.add('hidden');
            return;
          }

          progressText.textContent = `กำลังอัปโหลด ${file.name} (${i + 1}/${imageFiles.length})...`;

          const reader = new FileReader();
          const base64Data = await new Promise((resolve, reject) => {
            reader.onload = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(file);
          });
          const base64String = String(base64Data).split(',')[1];

          const imageFormData = new FormData();
          imageFormData.append('action', 'uploadToDrive');
          imageFormData.append('fileData', base64String);
          const startDateStr = document.getElementById('startDate').value;
          const employeeIdVal = (document.getElementById('employeeId').value || 'UNKNOWN').trim();

        const yyyymmdd = startDateStr
            ? startDateStr.replace(/-/g, '')
            : new Date().toISOString().slice(0,10).replace(/-/g, '');

        const fileNameWithDate = `${yyyymmdd}_${employeeIdVal}`;

        imageFormData.append('filename', fileNameWithDate);

          imageFormData.append('fileType', file.type);

          console.log(`Uploading ${file.name}...`);
          
          const uploadRes = await fetch(SCRIPT_URL, { method: 'POST', body: imageFormData });
          const uploadResult = await uploadRes.json();
          
          console.log(`Upload result for ${file.name}:`, uploadResult);
          
          if (uploadResult.success && uploadResult.data && uploadResult.data.fileUrl) {
            imageUrls.push(uploadResult.data.fileUrl);
            console.log(`✅ Uploaded successfully: ${uploadResult.data.fileUrl}`);
          } else {
            console.error(`❌ Failed to upload ${file.name}:`, uploadResult);
            alert(`ไม่สามารถอัปโหลด ${file.name} ได้: ${uploadResult.message || 'Unknown error'}`);
          }

          progressBar.style.width = `${((i + 1) / imageFiles.length) * 80}%`;
        }
        
        console.log('All uploads completed. URLs:', imageUrls);
      }

      // 2) Submit form
      const formData = new FormData();
      const employeeId = document.getElementById('employeeId').value.trim();
      const fullName = document.getElementById('fullName').value.trim();
      const startDate = document.getElementById('startDate').value;
      const endDate = document.getElementById('endDate').value;
      const leaveType = document.getElementById('leaveType').value;
      const reason = document.getElementById('reason').value.trim();
      const email = document.getElementById('email').value.trim();
      if (!employeeId || !fullName || !startDate || !endDate || !leaveType || !email) {
        throw new Error('ข้อมูลไม่ครบถ้วน กรุณาตรวจสอบอีกครั้ง');
      }

      formData.append('employeeId', employeeId);
      formData.append('fullName', fullName);
      formData.append('department', document.getElementById('department').value);
      formData.append('position', document.getElementById('position').value);
      formData.append('startDate', startDate);
      formData.append('endDate', endDate);
      formData.append('leaveType', leaveType);
      formData.append('reason', reason);
      formData.append('email', email);
      formData.append('phone', document.getElementById('phone').value.trim());
      // ===== 🔽 เพิ่ม 1 บรรทัดนี้ 🔽 =====
      const selectedDuration = document.querySelector('input[name="leaveDuration"]:checked');
      const leaveDurationValue = selectedDuration ? selectedDuration.value : 'full'; // ถ้าไม่เจอกันเหนียว

      formData.append('leaveDuration', leaveDurationValue); // ส่งค่า 'full', 'morning', or 'afternoon'
      // ===== 🔼 สิ้นสุดโค้ดที่เพิ่ม 🔼 =====
      formData.append('imageUrls', JSON.stringify(imageUrls));
      formData.append('altPhone', document.getElementById('altPhone').value.trim());
      formData.append('action', 'submitLeave');
      formData.append('timestamp', new Date().toISOString());

      progressBar.style.width = '90%';

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 45000);
      const response = await fetch(SCRIPT_URL, { method: 'POST', body: formData, signal: controller.signal });
      clearTimeout(timeoutId);

      if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);

      const result = await response.json();
      if (!result.success) throw new Error(result.message || 'การส่งข้อมูลล้มเหลว');

      // success
      progressBar.style.width = '100%';
      progressText.textContent = 'ส่งข้อมูลสำเร็จ!';

      setTimeout(() => {
        uploadProgress.classList.add('hidden');
        successModal.classList.remove('hidden');
        successModal.classList.add('flex');
      }, 1000);

      leaveForm.reset();
      // ===== 🔽 เพิ่ม 1 บรรทัดนี้ (เพื่อความแน่นอน) 🔽 =====
      if (document.getElementById('leaveDuration_full')) document.getElementById('leaveDuration_full').checked = true;
      // ===== 🔼 สิ้นสุดโค้ดที่เพิ่ม 🔼 =====
      document.getElementById('submitDate').value = new Date().toLocaleDateString('th-TH', { year: 'numeric', month: 'long', day: 'numeric' });
      otpVerified = false;
      currentOtp = '';
      return;
    } catch (err) {
      console.error(`Submit attempt ${retry + 1} failed:`, err);
      retry++;
      if (retry >= maxRetries) {
        let msg = 'เกิดข้อผิดพลาดในการส่งข้อมูล';
        if (err.name === 'AbortError') msg = 'การส่งข้อมูลใช้เวลานานเกินไป กรุณาลองใหม่อีกครั้ง';
        else if (err.message) msg += ': ' + err.message;
        alert(msg + '\n\nกรุณาตรวจสอบการเชื่อมต่ออินเทอร์เน็ตและลองใหม่อีกครั้ง');
        break;
      } else {
        progressText.textContent = `กำลังลองใหม่... (ครั้งที่ ${retry + 1}/${maxRetries})`;
        await new Promise(r => setTimeout(r, 2000));
      }
    }
  }

  isSubmitting = false;
  submitBtn.disabled = false;
  submitText.textContent = 'ยื่นคำร้อง';
  submitLoading.classList.add('hidden');
  document.getElementById('uploadProgress').classList.add('hidden');
  document.getElementById('progressBar').style.width = '0%';
}

// Success modal close
document.getElementById('closeModal').addEventListener('click', () => {
  successModal.classList.add('hidden');
  successModal.classList.remove('flex');
});

// =========================
/** Status page: search & results */
// =========================
// =========================
/** Status page: search & results */
// =========================
document.getElementById('searchBtn').addEventListener('click', async () => {
  const employeeId = document.getElementById('searchEmployeeId').value.trim();
  if (!employeeId) { alert('กรุณาใส่รหัสพนักงาน'); return; }

  const btn = document.getElementById('searchBtn');
  const originalText = btn.textContent;

  try {
    btn.textContent = 'กำลังค้นหา...';
    btn.disabled = true;

    const response = await fetch(`${SCRIPT_URL}?action=getLeaveStatus&employeeId=${encodeURIComponent(employeeId)}`);
    if (!response.ok) throw new Error('Network response was not ok');

    const result = await response.json();
    if (result.success && result.data.length > 0) {
      const formatted = result.data.map(item => {
        const employeeIdFromSheet = item.employeeId || item['รหัสพนักงาน'] || item['Employee ID'] || item['รหัส'] || item['ID'] || employeeId;
        const startDate = item.startDate || item['วันที่เริ่มลา'] || item['Start Date'] || item['วันเริ่ม'] || '';
        const endDate = item.endDate || item['วันที่สิ้นสุดการลา'] || item['End Date'] || item['วันสิ้นสุด'] || '';
        const leaveType = item.leaveType || item['ประเภทการลา'] || item['Leave Type'] || item['ประเภท'] || '-';
        const reason = item.reason || item['เหตุผลการลา'] || item['Reason'] || item['รายละเอียด'] || '-';
        const status = mapStatusToEnglish(item.status || item['สถานะ'] || item['Status'] || 'รอการอนุมัติ');
        const fullName = item.fullName || item['ชื่อ-นามสกุล'] || item['Full Name'] || item['ชื่อ'] || '-';
        const department = item.department || item['แผนก'] || item['Department'] || '-';
        const position = item.position || item['ตำแหน่ง'] || item['Position'] || '-';
        const timestamp = item.timestamp || item['วันที่ยื่นคำร้อง'] || item['วันลงทะเบียน'] || item['วันที่ส่งคำร้อง'] || item['Timestamp'] || '';
        const remark = item.remark || '';
        
        // 👇 บรรทัดที่เพิ่มเข้ามา
        const halfDayDetail = item.halfDayDetail || item['รายละเอียดครึ่งวัน'] || '';

        return {
          employeeId: employeeIdFromSheet,
          date: `${formatDate(startDate)} - ${formatDate(endDate)}`,
          leaveType,
          reason,
          status,
          statusClass: getStatusClass(status),
          timestamp,
          timestampFormatted: formatDateTime(timestamp),
          fullName,
          department,
          position,
          startDate,
          endDate,
          halfDayDetail, // <-- 👇 เพิ่ม property นี้
          remark
        };
      });

      displayStatusResults(formatted);
    } else {
      const searchedEmployeeId = employeeId;
// (โค้ดส่วนที่เหลือของ event listener เหมือนเดิม)

    }
  } catch (error) {

  } finally {
    btn.textContent = originalText;
    btn.disabled = false;
  }
});

function displayStatusResults(data) {
  const statusResults = document.getElementById('statusResults');
  const statusTableBody = document.getElementById('statusTableBody');
  const noResults = document.getElementById('noResults');

  if (data.length === 0) {
    noResults.classList.remove('hidden');
    statusResults.classList.add('hidden');
    return;
  }

  if (data.length > 0 && data[0].employeeId) fetchLeaveBalance(data[0].employeeId);

  statusTableBody.innerHTML = '';
  data.forEach(item => {
    const row = document.createElement('tr');
    row.className = 'hover:bg-gray-50 transition-colors';
    row.innerHTML = `
      <td class="px-3 py-3 text-sm font-medium text-gray-900">${item.employeeId || '-'}</td>
      <td class="px-3 py-3 text-sm text-gray-900">${item.fullName || '-'}</td>
      <td class="px-3 py-3 text-sm text-gray-600">${item.department || '-'}</td>
      <td class="px-3 py-3 text-sm">
        <div class="font-medium text-blue-600">${item.leaveType || '-'}</div>
        <div class="text-xs text-gray-500 mt-1">คลิกแถวเพื่อดูรายละเอียด</div>
      </td>

      <td class="px-3 py-3 text-sm text-gray-600">${item.halfDayDetail || '-'}</td>
      
      <td class="px-3 py-3 text-sm text-gray-700 max-w-xs cursor-pointer hover:bg-blue-50 transition-colors"
          onclick="showStatusLeaveDetail('${item.employeeId}', '${item.timestamp}')">
        <div class="truncate" title="${item.reason}">
          ${item.reason && item.reason.length > 30 ? item.reason.substring(0, 30) + '...' : item.reason}
        </div>
        <div class="text-xs text-blue-500 mt-1">คลิกเพื่อดูเต็ม</div>
      </td>
      <td class="px-3 py-3 text-sm text-gray-900">
        <div class="font-medium">${item.startDate ? formatDate(item.startDate) : '-'}</div>
        <div class="text-xs text-gray-500">ถึง ${item.endDate ? formatDate(item.endDate) : '-'}</div>
      </td>
      <td class="px-3 py-3 text-sm text-gray-900">
        <div class="font-medium text-green-600">${item.timestamp ? formatDate(item.timestamp) : '-'}</div>
        <div class="text-xs text-gray-500">${item.timestamp ? formatTime(item.timestamp) : ''}</div>
      </td>
      <td class="px-3 py-3 text-sm font-medium text-purple-600">
        ${item.startDate && item.endDate ? calculateLeaveDays(item.startDate, item.endDate) + ' วัน' : '-'}
      </td>
      <td class="px-3 py-3">
        <span class="px-3 py-1 text-xs font-medium rounded-full ${getStatusClass(item.status)}">
          ${getStatusText(item.status)}
        </span>
      </td>
      <td class="px-3 py-3 text-sm text-gray-700 max-w-xs truncate" title="${item.remark || ''}">
          ${item.remark || '-'}
      </td>
    `;
    statusTableBody.appendChild(row);
  });

  noResults.classList.add('hidden');
  statusResults.classList.remove('hidden');
}
async function fetchLeaveBalance(employeeId) {
  try {
    const response = await fetch(`${SCRIPT_URL}?action=getLeaveBalance&employeeId=${encodeURIComponent(employeeId)}`);
    const result = await response.json();

    if (result.success && result.data) {
      document.getElementById('statusLeaveBalance').classList.remove('hidden');
      document.getElementById('statusPersonalLeave').textContent = result.data.personalLeave || 0;
      document.getElementById('statusSickLeave').textContent = result.data.sickLeave || 0;
    } else {
      document.getElementById('statusLeaveBalance').classList.add('hidden');
    }
  } catch (error) {
    console.error('Error fetching leave balance:', error);
    document.getElementById('statusLeaveBalance').classList.add('hidden');
  }
}

const checkBalanceBtn = document.getElementById('checkBalanceBtn');
if (checkBalanceBtn) {
  const balanceResultBox = document.getElementById('balanceResultBox');
  const balanceEmployee = document.getElementById('balanceEmployee');
  const balancePersonal = document.getElementById('balancePersonal');
  const balanceSick = document.getElementById('balanceSick');

 checkBalanceBtn.addEventListener('click', async () => {
  const empId = document.getElementById('searchEmployeeId').value.trim();
  if (!empId) { alert('กรุณากรอกรหัสพนักงาน'); return; }

  const originalText = checkBalanceBtn.textContent;
  checkBalanceBtn.textContent = 'กำลังค้นหา...';
  checkBalanceBtn.disabled = true;

  try {
    const url = `${SCRIPT_URL}?action=getLeaveBalance&employeeId=${encodeURIComponent(empId)}`;
    const res = await fetch(url);
    const data = await res.json();

    balanceResultBox.classList.remove('hidden');

    if (data.success && data.data) {
      balanceEmployee.textContent = empId;
      balancePersonal.textContent = data.data.personalLeave || 0;
      balanceSick.textContent = data.data.sickLeave || 0;

      const isCM = empId.slice(0, 2).toUpperCase() === 'CM';
      const personalText = isCM ? 'จำนวนการลา' : 'ลากิจคงเหลือ';
      const sickText     = isCM ? 'จำนวนการลาคงเหลือ' : 'ลาป่วยคงเหลือ';
      const lbl1 = document.getElementById('balanceLabelPersonal');
      const lbl2 = document.getElementById('balanceLabelSick');
      if (lbl1) lbl1.textContent = personalText;
      if (lbl2) lbl2.textContent = sickText;

    } else {
      balanceEmployee.textContent = empId;
      balancePersonal.textContent = '-';
      balanceSick.textContent = '-';
      alert('ไม่พบข้อมูลวันลาของพนักงานนี้');
    }
  } catch (err) {
    console.error(err);
    alert('เกิดข้อผิดพลาดในการดึงข้อมูลวันลาคงเหลือ');
  } finally {
    checkBalanceBtn.textContent = originalText;
    checkBalanceBtn.disabled = false;
  }
});
}

// Manager Login
document.getElementById('managerLoginForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const username = document.getElementById('managerUsername').value.trim();
  const password = document.getElementById('managerPassword').value.trim();

  if (username === 'manager' && password === 'manager123') {
    isManagerLoggedIn = true;
    localStorage.setItem('managerLoggedIn', 'true');   // ✅ เพิ่มบรรทัดนี้
    showPage('managerDashboard');
  } else {
    alert('ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
  }
});


// Manager Logout
document.getElementById('managerLogoutBtn').addEventListener('click', () => {
  if (managerAbortCtrl) {
    try { managerAbortCtrl.abort(); } catch(e) {}
    managerAbortCtrl = null;
  }
  isManagerLoggedIn = false;
  localStorage.removeItem('managerLoggedIn');  // ✅ เพิ่มบรรทัดนี้
  isLoadingManager = false;
  showPage('home');
});


// Data Manager
async function loadManagerData() {
  if (isLoadingManager) return;
  isLoadingManager = true;

  if (managerAbortCtrl) { try { managerAbortCtrl.abort(); } catch(e){} }
  managerAbortCtrl = new AbortController();

  try {
    const response = await fetch(`${SCRIPT_URL}?action=getAllLeaves`, {
      signal: managerAbortCtrl.signal
    });

    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const result = await response.json();
    if (!(result.success && result.data)) {
      if (currentPage === 'managerDashboard') alert('ไม่สามารถโหลดข้อมูลได้');
      return;
    }

    const tableBody = document.getElementById('managerTableBody');
    tableBody.innerHTML = '';

    const pendingRequests = result.data.filter(item =>
      (item['สถานะ'] || item.status || '').includes('รอ')
    );

    if (pendingRequests.length === 0) {
      tableBody.innerHTML = `
        <tr><td colspan="10" class="text-center py-6 text-gray-500">ไม่มีคำร้องที่รออนุมัติ</td></tr>`; // <-- ⚠️ แก้เป็น 10
    } else {
      pendingRequests.forEach(item => {
        const empId = item['รหัสพนักงาน'] || item.employeeId || '-';
        const name = item['ชื่อ-นามสกุล'] || item.fullName || '-';
        const type = item['ประเภทการลา'] || item.leaveType || '-';
        const reason = item['เหตุผลการลา'] || item.reason || '';

        // 👇 บรรทัดที่เพิ่มเข้ามา
        const halfDayDetail = item['รายละเอียดครึ่งวัน'] || item.halfDayDetail || '';
        
        const start = item['วันที่เริ่มลา'] || item.startDate || '-';
        const end   = item['วันที่สิ้นสุดการลา'] || item.endDate || '-';
        const days  = item['จำนวนวัน'] && item['จำนวนวัน'].toString().trim() !== ''
          ? item['จำนวนวัน']
          : (start && end ? calculateLeaveDays(start, end) : '-');
        const statusText = item['สถานะ'] || item.status || 'รออนุมัติ';
        const timestamp  = item['วันที่ยื่นคำร้อง'] || item.timestamp || '-';
        

        const row = document.createElement('tr');
        row.innerHTML = `
          <td class="px-4 py-2 text-sm text-gray-800">${empId}</td>
          <td class="px-4 py-2 text-sm text-gray-800">${name}</td>
          <td class="px-4 py-2 text-sm text-gray-800">${type}</td>

          <td class="px-4 py-2 text-sm text-gray-800">${halfDayDetail || '-'}</td>

          <td class="px-4 py-2 text-sm text-gray-800 js-mgr-reason cursor-pointer hover:bg-blue-50">
            <div class="truncate" title="${reason}">
              ${reason && reason.length > 40 ? reason.substring(0,40)+'…' : reason}
            </div>
            <div class="text-xs text-blue-500 mt-1">คลิกเพื่อดูเต็ม</div>
          </td>
          <td class="px-4 py-2 text-sm text-gray-800">${formatDate(start)} - ${formatDate(end)}</td>
          <td class="px-4 py-2 text-sm text-gray-800">${days}</td>
          <td class="px-4 py-2 text-sm font-semibold text-yellow-600">${statusText}</td>
          <td class="px-4 py-2 text-sm">
            <button class="bg-green-500 hover:bg-green-600 text-white px-3 py-1 rounded-md mr-2 js-approve-btn"
              data-empid="${empId}" data-timestamp="${timestamp}">อนุมัติ</button>
            <button class="bg-red-500 hover:bg-red-600 text-white px-3 py-1 rounded-md js-reject-btn"
              data-empid="${empId}" data-timestamp="${timestamp}">ไม่อนุมัติ</button>
          </td>
          <td class="px-4 py-2 text-sm text-gray-700">${item.remark || '-'}</td> `
          ;
          
        tableBody.appendChild(row);

                // ผูก Event Listener กับปุ่ม
        // ผูก Event Listener กับปุ่ม
          const approveBtn = row.querySelector('.js-approve-btn');
          const rejectBtn = row.querySelector('.js-reject-btn');

          if (approveBtn) {
            approveBtn.addEventListener('click', (e) => {
              const empId = e.target.dataset.empid;
              const timestamp = e.target.dataset.timestamp;
              updateLeaveStatus(empId, timestamp, 'approved', row); // <-- เพิ่ม 'row'
            });
          }
          
          if (rejectBtn) {
            rejectBtn.addEventListener('click', (e) => {
              const empId = e.target.dataset.empid;
              const timestamp = e.target.dataset.timestamp;
              
              // === 🔽 โค้ดที่เพิ่มเข้ามา ===
              const reason = prompt("กรุณาใส่เหตุผลในการไม่อนุมัติ (ถ้ามี):");
              
              // ถ้าผู้ใช้กด "Cancel" (reason จะเป็น null) ให้หยุดทำงาน
              if (reason === null) {
                console.log('User cancelled rejection.');
                return; // หยุด ไม่ทำอะไรต่อ
              }
              // === 🔼 สิ้นสุดโค้ดที่เพิ่มเข้ามา ===

              updateLeaveStatus(empId, timestamp, 'rejected', row, reason); // <-- ส่ง reason เข้าไปด้วย
            });
          }
          // === 🔽 โค้ดที่ต้องเพิ่ม ===
          // ผูก Event Listener กับช่องรายละเอียด (คลิกเพื่อดูเต็ม)
          const reasonCell = row.querySelector('.js-mgr-reason');
          if (reasonCell) {
            // 'item' คือตัวแปรจาก forEach loop (บรรทัด 1324)
            reasonCell.addEventListener('click', () => {
              showManagerLeaveDetail(item); 
            });
          }
          // === 🔼 สิ้นสุดโค้ดที่ต้องเพิ่ม ===
      });
    }

    await renderLeaveChartsFor(result.data, {
      yearPicker: 'mgrYearPicker',
      empPicker: 'mgrEmpPicker',
      empTypePicker: 'mgrEmpTypePicker',
      employeeLeaveChart: 'mgrEmployeeLeaveChart',
      empTypeByMonthChart: 'mgrEmpTypeByMonthChart',
      monthlyLeaveChart: 'mgrMonthlyLeaveChart',
      chartSection: 'mgrChartSection'
    });

  } catch (err) {
    if (err.name === 'AbortError') {
      console.debug('Manager fetch aborted (page changed).');
    } else {
      
      
        
      
    }
  } finally {
    isLoadingManager = false;
    managerAbortCtrl = null;
  }
}

window.showManagerLeaveDetail = function showManagerLeaveDetail(item) {
  const modal = document.getElementById('statusDetailModal');
  const modalTitle = document.getElementById('modalTitle');
  const modalContent = document.getElementById('modalContent');

  const empId      = item['รหัสพนักงาน'] || item.employeeId || '-';
  const fullName   = item['ชื่อ-นามสกุล'] || item.fullName || '-';
  const dept       = item['แผนก'] || item.department || '-';
  const position   = item['ตำแหน่ง'] || item.position || '-';
  const email      = item['อีเมล'] || item.email || '-';
  const phone      = item['เบอร์โทรติดต่อ'] || item.phone || '-';
  const type       = item['ประเภทการลา'] || item.leaveType || '-';
  const reason     = item['เหตุผลการลา'] || item.reason || '-';
  const start      = item['วันที่เริ่มลา'] || item.startDate || '';
  const end        = item['วันที่สิ้นสุดการลา'] || item.endDate || '';
  const days       = (item['จำนวนวัน'] ?? item.days) || (start && end ? calculateLeaveDays(start, end) : '-');
  const status     = item['สถานะ'] || item.status || 'รออนุมัติ';
  const timestamp  = item['วันที่ยื่นคำร้อง'] || item.timestamp || '';
  const attachment = item['ไฟล์แนบ'] || item.attachment || item['imageUrl'] || item.imageUrl || '';

  modalTitle.textContent = `รายละเอียดการลาของ ${fullName || empId}`;

  let attachmentHTML = '';
  if (attachment && attachment !== '-') {
    const isImage = /\.(png|jpe?g|gif|webp)$/i.test(attachment.trim());
    attachmentHTML = `
      <div class="mt-6">
        <p class="text-sm font-medium text-gray-600 mb-3">เอกสารแนบ</p>
        <div class="bg-gray-50 p-4 rounded-lg border">
          ${isImage ? `<img src="${attachment}" alt="ไฟล์แนบ" class="max-w-full rounded-lg border shadow-sm mb-3" />` : ''}
          <a href="${attachment}" target="_blank" rel="noopener noreferrer"
             class="inline-flex items-center px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors">
             🔎 ดูเอกสารแนบ
          </a>
          <p class="text-xs text-gray-500 mt-2">คลิกเพื่อเปิดในแท็บใหม่</p>
        </div>
      </div>`;
  }

  modalContent.innerHTML = `
    <div class="bg-white p-6 rounded-xl border border-gray-200">
      <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div class="space-y-4">
          <div><p class="text-sm font-medium text-gray-600">รหัสพนักงาน</p>
            <p class="text-lg font-semibold text-gray-900">${empId}</p></div>
          <div><p class="text-sm font-medium text-gray-600">ชื่อ-นามสกุล</p>
            <p class="text-lg font-semibold text-gray-900">${fullName}</p></div>
          <div><p class="text-sm font-medium text-gray-600">แผนก</p>
            <p class="text-lg font-semibold text-gray-900">${dept}</p></div>
          <div><p class="text-sm font-medium text-gray-600">ตำแหน่ง</p>
            <p class="text-lg font-semibold text-gray-900">${position}</p></div>
          <div><p class="text-sm font-medium text-gray-600">อีเมล</p>
            <p class="text-lg font-semibold text-blue-600">${email}</p></div>
          <div><p class="text-sm font-medium text-gray-600">เบอร์โทรติดต่อ</p>
            <p class="text-lg font-semibold text-gray-900">${phone}</p></div>
        </div>
        <div class="space-y-4">
          <div><p class="text-sm font-medium text-gray-600">ประเภทการลา</p>
            <p class="text-lg font-semibold text-blue-600">${type}</p></div>
          <div><p class="text-sm font-medium text-gray-600">วันที่เริ่มลา</p>
            <p class="text-lg font-semibold text-gray-900">${start ? formatDate(start) : '-'}</p></div>
          <div><p class="text-sm font-medium text-gray-600">วันที่สิ้นสุดการลา</p>
            <p class="text-lg font-semibold text-gray-900">${end ? formatDate(end) : '-'}</p></div>
          <div><p class="text-sm font-medium text-gray-600">จำนวนวันลา</p>
            <p class="text-lg font-semibold text-purple-600">${days} วัน</p></div>
          <div><p class="text-sm font-medium text-gray-600">สถานะ</p>
            <span class="px-4 py-2 text-sm font-medium rounded-full ${getStatusClass(mapStatusToEnglish(status))}">
              ${getStatusText(mapStatusToEnglish(status))}
            </span></div>
          <div><p class="text-sm font-medium text-gray-600">วันที่ส่งคำร้อง</p>
            <p class="text-lg font-semibold text-green-600">${timestamp ? formatDate(timestamp) : '-'}</p>
            <p class="text-sm text-gray-500">${timestamp ? formatTime(timestamp) : ''}</p></div>
        </div>
      </div>

      <div class="mt-6">
        <p class="text-sm font-medium text-gray-600 mb-2">เหตุผลการลา</p>
        <div class="bg-gray-50 p-4 rounded-lg border">
          <p class="text-gray-900 whitespace-pre-line">${reason}</p>
        </div>
      </div>

      ${attachmentHTML}
    </div>
  `;

  modal.classList.remove('hidden');
  modal.classList.add('flex');
};

async function renderLeaveChartsFor(data, ids) {
  const approved = data.filter(i => mapStatusToEnglish(i.status || i['สถานะ'] || 'รอการอนุมัติ') === 'approved');

  const el = (key) => document.getElementById(ids[key]);

  function wireFilters(approvedData) {
    const yearSel = el('yearPicker');
    const empSel  = el('empPicker');
    const empTypeSel = el('empTypePicker');

    if (!yearSel || !empSel || !empTypeSel) return;

    const years = Array.from(new Set(
      approvedData.map(i => i.startDate ? new Date(i.startDate).getFullYear() : null).filter(Boolean)
    )).sort((a,b) => b - a);

    yearSel.innerHTML = '<option value="">ทั้งหมด</option>' + years.map(y => `<option value="${y}">${y}</option>`).join('');

    const empSeen = new Set();
    const empList = [];
    approvedData.forEach(i => {
      const id = i.employeeId || i['รหัสพนักงาน'] || '';
      if (id && !empSeen.has(id)) {
        empSeen.add(id);
        empList.push({ id, name: i.fullName || i['ชื่อ-นามสกุล'] || '' });
      }
    });
    empSel.innerHTML = '<option value="">ทั้งหมด</option>' +
      empList.map(u => `<option value="${u.id}">${u.id}${u.name ? ' - ' + u.name : ''}</option>`).join('');

    const getEmployeeType = (employeeId) => {
      const p = (employeeId || '').substring(0,2).toUpperCase();
      if (p === 'WC') return 'WC';
      if (p === 'CM') return 'CM';
      return null;
    };

    const getFilters = () => ({
      year: yearSel.value,
      emp: empSel.value,
      empType: empTypeSel.value
    });

    let empTypeByMonthChart = null;
    function buildEmpMonthlyForEmployee(rows, empId) {
      const labels = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'];
      const sick = Array(12).fill(0), personal = Array(12).fill(0), maternity = Array(12).fill(0);
      rows.forEach(i => {
        if (empId && i.employeeId !== empId) return;
        const m = i.startDate ? new Date(i.startDate).getMonth() : null;
        if (m === null) return;
        const days = Number(i['จำนวนวัน']) || calculateLeaveDays(i.startDate, i.endDate);
        if (i.leaveType === 'ลาป่วย') sick[m] += days;
        else if (i.leaveType === 'ลากิจ') personal[m] += days;
        else if (i.leaveType === 'ลาคลอด') maternity[m] += days;
      });
      const ctx = el('empTypeByMonthChart').getContext('2d');
      if (empTypeByMonthChart) empTypeByMonthChart.destroy();
      empTypeByMonthChart = new Chart(ctx, {
        type: 'bar',
        data: {
          labels,
          datasets: [
            { label: 'ลาป่วย (วัน)',  data: sick,      backgroundColor: '#36A2EB' },
            { label: 'ลากิจ (วัน)',   data: personal,  backgroundColor: '#4BC0C0' },
            { label: 'ลาคลอด (วัน)', data: maternity, backgroundColor: '#9966FF' }
          ]
        },
        options: { responsive: true, scales: { x: { stacked: true }, y: { stacked: true, beginAtZero: true } },
          plugins: { legend: { position: 'bottom' } } }
      });
    }

    function buildEmployeeTotalChart(rows) {
      const sumByEmp = {};
      rows.forEach(i => {
        const days = Number(i['จำนวนวัน']) || calculateLeaveDays(i.startDate, i.endDate);
        const key  = i.fullName || i.employeeId || '-';
        sumByEmp[key] = (sumByEmp[key] || 0) + days;
      });
      const labels = Object.keys(sumByEmp);
      const values = Object.values(sumByEmp);
      const ctx = el('employeeLeaveChart').getContext('2d');
      if (window[ids.employeeLeaveChart]) window[ids.employeeLeaveChart].destroy?.();
      window[ids.employeeLeaveChart] = new Chart(ctx, {
        type: 'bar',
        data: { labels, datasets: [{ label: 'จำนวนวันลา (อนุมัติแล้ว)', data: values, backgroundColor: '#4CAF50' }] },
        options: { responsive: true, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true } } }
      });
    }

    function buildMonthlyTypeChart(rows) {
      const monthly = {};
      rows.forEach(i => {
        const m = i.startDate ? new Date(i.startDate).getMonth() : null;
        if (m === null) return;
        monthly[m] ??= { ลาป่วย: 0, ลากิจ: 0, ลาคลอด: 0 };
        const days = Number(i['จำนวนวัน']) || calculateLeaveDays(i.startDate, i.endDate);
        monthly[m][i.leaveType] = (monthly[m][i.leaveType] || 0) + days;
      });
      const months = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'];
      const sick = months.map((_, i) => monthly[i]?.['ลาป่วย'] || 0);
      const personal = months.map((_, i) => monthly[i]?.['ลากิจ'] || 0);
      const maternity = months.map((_, i) => monthly[i]?.['ลาคลอด'] || 0);

      const ctx2 = el('monthlyLeaveChart').getContext('2d');
      if (window[ids.monthlyLeaveChart]) window[ids.monthlyLeaveChart].destroy?.();
      window[ids.monthlyLeaveChart] = new Chart(ctx2, {
        type: 'bar',
        data: { labels: months,
          datasets: [
            { label: 'ลาป่วย', data: sick, backgroundColor: '#36A2EB' },
            { label: 'ลากิจ', data: personal, backgroundColor: '#4BC0C0' },
            { label: 'ลาคลอด', data: maternity, backgroundColor: '#9966FF' }
          ] },
        options: { responsive: true, scales: { y: { beginAtZero: true } }, plugins: { legend: { position: 'bottom' } } }
      });
    }

    function applyAndRender() {
      const { year, emp, empType } = getFilters();
      const filtered = approvedData.filter(i => {
        const yOk  = year ? (i.startDate && new Date(i.startDate).getFullYear().toString() === year) : true;
        const empOk = emp ? (i.employeeId === emp) : true;
        const typeOk = empType ? ((i.employeeId || '').substring(0,2).toUpperCase() === empType) : true;
        return yOk && empOk && typeOk;
      });

      buildEmployeeTotalChart(filtered);
      buildEmpMonthlyForEmployee(filtered, emp);
      buildMonthlyTypeChart(filtered);

      const anchor = el('chartSection');
      if (anchor) anchor.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    yearSel.addEventListener('change', applyAndRender);
    empSel.addEventListener('change', applyAndRender);
    empTypeSel.addEventListener('change', applyAndRender);
    applyAndRender();
  }

  wireFilters(approved);
}

// ใช้เฉพาะหน้า Manager
async function mgrUpdateLeaveStatus(empId, ts, status) {
  const approvedBy = localStorage.getItem('managerName') || 'Manager';
  // บางรายการอาจไม่มี timestamp -> ส่งค่าว่าง เพื่อให้ฝั่ง GAS จับคู่ด้วย employeeId ได้
  const timestamp = (ts && ts !== '-') ? ts : '';

  const fd = new FormData();
  fd.append('action', 'updateLeaveStatus');
  fd.append('employeeId', empId);
  fd.append('timestamp', timestamp);
  fd.append('status', status);
  fd.append('approvedBy', approvedBy);
  fd.append('approvedDate', new Date().toISOString());

  const res = await fetch(SCRIPT_URL, { method: 'POST', body: fd });
  const result = await res.json();
  if (result.success) {
    alert('อัปเดตสถานะสำเร็จ');
    await loadManagerData(); // รีโหลดตาราง
  } else {
    alert('ไม่สามารถอัปเดตสถานะได้: ' + (result.message || 'Unknown error'));
  }
}


// =========================
/** HR Login / Dashboard */
// =========================
document.getElementById('hrLoginForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const username = document.getElementById('hrUsername').value;
  const password = document.getElementById('hrPassword').value;
  if (username === 'hr' && password === 'hr123') {
    isHRLoggedIn = true;
    showPage('hrLogin');
  } else {
    alert('ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
  }
});

document.getElementById('logoutBtn').addEventListener('click', () => {
  isHRLoggedIn = false;
  showPage('home');
});


// =========================
/** HR Login / Dashboard */
// =========================
document.getElementById('hrLoginForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const username = document.getElementById('hrUsername').value;
  const password = document.getElementById('hrPassword').value;
  if (username === 'hr' && password === 'hr123') {
    isHRLoggedIn = true;
    showPage('hrLogin');
  } else {
    alert('ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
  }
});

document.getElementById('logoutBtn').addEventListener('click', () => {
  isHRLoggedIn = false;
  showPage('home');
});

async function loadHRData() {
  try {
    const response = await fetch(`${SCRIPT_URL}?action=getAllLeaves`);
    if (!response.ok) throw new Error('Network response was not ok');

    const result = await response.json();
    if (result.success) {
      if (result.data.length > 0) console.log('Available keys:', Object.keys(result.data[0]));

      leaveData = result.data.map((item, index) => ({
        id: item.id || `leave_${index}_${Date.now()}`,
        employeeId: item.employeeId || item['รหัสพนักงาน'] || item['Employee ID'] || item['รหัส'] || '-',
        fullName: item.fullName || item['ชื่อ-นามสกุล'] || item['Full Name'] || item['ชื่อ'] || item['Name'] || '-',
        department: item.department || item['แผนก'] || item['Department'] || '-',
        position: item.position || item['ตำแหน่ง'] || item['Position'] || '-',
        startDate: item.startDate || item['วันที่เริ่มลา'] || item['Start Date'] || item['วันเริ่ม'] || '',
        endDate: item.endDate || item['วันที่สิ้นสุดการลา'] || item['End Date'] || item['วันสิ้นสุด'] || '',
        leaveType: item.leaveType || item['ประเภทการลา'] || item['Leave Type'] || item['Type'] || item['ประเภท'] || '-',
        reason: item.reason || item['เหตุผลการลา'] || item['Reason'] || item['รายละเอียด'] || item['เหตุผล'] || '-',
        phone: item.phone || item['เบอร์โทรติดต่อ'] || item['Phone'] || item['เบอร์'] || '-',
        email: item.email || item['อีเมล'] || item['Email'] || '-',
        status: mapStatusToEnglish(item.status || item['สถานะ'] || item['Status'] || 'รอการอนุมัติ'),
        timestamp: item.timestamp || item['วันที่ยื่นคำร้อง'] || item['วันลงทะเบียน'] || item['วันที่ส่งคำร้อง'] || item['Timestamp'] || item['วันที่'] || '',
        approvedBy: item.approvedBy || item['อนุมัติโดย'] || item['Approved By'] || '',
        approvedDate: item.approvedDate || item['วันที่อนุมัติ'] || item['Approved Date'] || '',
        imageUrl: item.imageUrl || item['รูปภาพ'] || item['Image'] || '',
        remark: item.remark || '',

        // 👇 บรรทัดที่เพิ่มเข้ามา
        halfDayDetail: item.halfDayDetail || item['รายละเอียดครึ่งวัน'] || ''
      }));

      updateHRSummary(leaveData);
      displayHRTable(leaveData);
      await renderLeaveCharts(leaveData);
      setupDateRangeFilter();
      await loadEmployeeList();

    } else {
      console.error('Failed to load HR data:', result.message);
      updateHRSummary([]);
      displayHRTable([]);
    }
  } catch (error) {
    console.error('Error loading HR data:', error);
    
  }
}

 async function renderLeaveCharts(data) {
  const approved = data.filter(i => i.status === 'approved');


    // ---------- ฟิลเตอร์ด้านบน: yearPicker + empPicker + empTypePicker ----------
  function wireFilters(approvedData) {
    const yearSel = document.getElementById('yearPicker');
    const empSel  = document.getElementById('empPicker');
    const empTypeSel = document.getElementById('empTypePicker'); // ✅ เพิ่มฟิลเตอร์ประเภทการจ้าง

    if (!yearSel || !empSel || !empTypeSel) return;

    // 1) เติมปี (จาก startDate) — เรียงใหม่มา -> เก่า
    const years = Array.from(new Set(
      approvedData
        .map(i => i.startDate ? new Date(i.startDate).getFullYear() : null)
        .filter(y => !!y)
    )).sort((a,b) => b - a);

    yearSel.innerHTML =
      '<option value="">ทั้งหมด</option>' +
      years.map(y => `<option value="${y}">${y}</option>`).join('');

    // 2) เติมรายชื่อพนักงาน (id - name)
    const empSeen = new Set();
    const empList = [];
    approvedData.forEach(i => {
      const id = i.employeeId || '';
      if (id && !empSeen.has(id)) {
        empSeen.add(id);
        empList.push({ id, name: i.fullName || '' });
      }
    });
    empSel.innerHTML =
      '<option value="">ทั้งหมด</option>' +
      empList.map(u => `<option value="${u.id}">${u.id}${u.name ? ' - ' + u.name : ''}</option>`).join('');

    // ✅ ฟังก์ชันตรวจสอบประเภทการจ้างจากรหัสพนักงาน
    function getEmployeeType(employeeId) {
      if (!employeeId) return null;
      const prefix = employeeId.substring(0, 2).toUpperCase();
      if (prefix === 'WC') return 'WC';
      if (prefix === 'CM') return 'CM';
      return null;
    }

    // ฟังก์ชันช่วย: อ่านค่าฟิลเตอร์ปัจจุบัน
    const getFilters = () => ({
      year: yearSel.value,       // '' = ทุกปี
      emp:  empSel.value,        // '' = ทุกพนักงาน
      empType: empTypeSel.value  // ✅ '' = ทั้งหมด, 'WC' = พนักงานประจำ, 'CM' = พนักงานสัญญาจ้าง
    });

    // ฟังก์ชันหลัก: กรอง + วาดกราฟ
    function applyAndRender() {
      const { year, emp, empType } = getFilters();

      // กรองชุดข้อมูลตามฟิลเตอร์
      const filtered = approvedData.filter(i => {
        const yOk  = year ? (i.startDate && new Date(i.startDate).getFullYear().toString() === year) : true;
        const empOk = emp  ? (i.employeeId === emp) : true;
        
        // ✅ กรองตามประเภทการจ้าง
        const typeOk = empType ? (getEmployeeType(i.employeeId) === empType) : true;
        
        return yOk && empOk && typeOk;
      });

      // กราฟ 1: รวมวันลาต่อพนักงาน (อนุมัติ) — ใช้ชุด filtered
      buildEmployeeTotalChart(filtered);

      // กราฟ 1b: แยกประเภทต่อเดือน (ของพนักงานที่เลือก ถ้าไม่เลือกจะรวมทุกคน) — จำกัดปีตามฟิลเตอร์
      buildEmpMonthlyForEmployee(filtered, emp);

      // กราฟ 2: จำนวนการลาแต่ละเดือน (จำแนกตามประเภท) — ใช้ชุด filtered
      buildMonthlyTypeChart(filtered);

      // เลื่อนกลับไปที่ส่วนกราฟ (ถ้าต้องการ)
      const anchor = document.getElementById('chartSection');
      if (anchor) anchor.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    // ผูกอีเวนต์
    yearSel.addEventListener('change', applyAndRender);
    empSel.addEventListener('change', applyAndRender);
    empTypeSel.addEventListener('change', applyAndRender);

    // เรียกครั้งแรก
    applyAndRender();
  }

  // >> ปรับ build ฟังก์ชันให้รับชุดข้อมูลที่กรองแล้ว <<

  function buildEmployeeTotalChart(rows) {
    const sumByEmp = {};
    rows.forEach(i => {
      const days = Number(i['จำนวนวัน']) || calculateLeaveDays(i.startDate, i.endDate);
      const key  = i.fullName || i.employeeId || '-';
      sumByEmp[key] = (sumByEmp[key] || 0) + days;
    });

    const labels = Object.keys(sumByEmp);
    const values = Object.values(sumByEmp);

    const ctx = document.getElementById('employeeLeaveChart').getContext('2d');
    if (window.employeeChart) window.employeeChart.destroy();
    window.employeeChart = new Chart(ctx, {
      type: 'bar',
      data: { labels, datasets: [{ label: 'จำนวนวันลา (อนุมัติแล้ว)', data: values, backgroundColor: '#4CAF50' }] },
      options: {
        responsive: true,
        plugins: { legend: { display: false } },
        scales: { y: { beginAtZero: true } }
      }
    });
  }

  let empTypeByMonthChart = null;
  function buildEmpMonthlyForEmployee(rows, empId) {
    const labels = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'];
    const sick = Array(12).fill(0), personal = Array(12).fill(0), maternity = Array(12).fill(0);

    rows.forEach(i => {
      if (empId && i.employeeId !== empId) return; // ถ้าเลือกพนักงาน ให้แสดงเฉพาะคนนั้น
      const m = i.startDate ? new Date(i.startDate).getMonth() : null;
      if (m === null) return;
      const days = Number(i['จำนวนวัน']) || calculateLeaveDays(i.startDate, i.endDate);
      if (i.leaveType === 'ลาป่วย') sick[m] += days;
      else if (i.leaveType === 'ลากิจ') personal[m] += days;
      else if (i.leaveType === 'ลาคลอด') maternity[m] += days;
    });

    const ctx = document.getElementById('empTypeByMonthChart').getContext('2d');
    if (empTypeByMonthChart) empTypeByMonthChart.destroy();
    empTypeByMonthChart = new Chart(ctx, {
      type: 'bar',
      data: {
        labels,
        datasets: [
          { label: 'ลาป่วย (วัน)',  data: sick,      backgroundColor: '#36A2EB' },
          { label: 'ลากิจ (วัน)',   data: personal,  backgroundColor: '#4BC0C0' },
          { label: 'ลาคลอด (วัน)', data: maternity, backgroundColor: '#9966FF' }
        ]
      },
      options: {
        responsive: true,
        scales: { x: { stacked: true }, y: { stacked: true, beginAtZero: true } },
        plugins: { legend: { position: 'bottom' } }
      }
    });
  }

  // กราฟสรุปประเภทต่อเดือน (รวมทุกคนหรือพนักงานที่เลือก ตามชุด rows)
  function buildMonthlyTypeChart(rows) {
    const monthly = {};
    rows.forEach(i => {
      const m = i.startDate ? new Date(i.startDate).getMonth() : null;
      if (m === null) return;
      monthly[m] ??= { ลาป่วย: 0, ลากิจ: 0, ลาคลอด: 0 };
      const days = Number(i['จำนวนวัน']) || calculateLeaveDays(i.startDate, i.endDate);
      monthly[m][i.leaveType] = (monthly[m][i.leaveType] || 0) + days;
    });
    const months = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'];
    const sick = months.map((_, i) => monthly[i]?.['ลาป่วย'] || 0);
    const personal = months.map((_, i) => monthly[i]?.['ลากิจ'] || 0);
    const maternity = months.map((_, i) => monthly[i]?.['ลาคลอด'] || 0);

    const ctx2 = document.getElementById('monthlyLeaveChart').getContext('2d');
    if (window.monthChart) window.monthChart.destroy();
    window.monthChart = new Chart(ctx2, {
      type: 'bar',
      data: {
        labels: months,
        datasets: [
          { label: 'ลาป่วย', data: sick, backgroundColor: '#36A2EB' },
          { label: 'ลากิจ', data: personal, backgroundColor: '#4BC0C0' },
          { label: 'ลาคลอด', data: maternity, backgroundColor: '#9966FF' }
        ]
      },
      options: {
        responsive: true,
        scales: { y: { beginAtZero: true } },
        plugins: { legend: { position: 'bottom' } }
      }
    });
  }

  // เรียกใช้งาน
  wireFilters(approved);
}


function setupDateRangeFilter() {
  const filterBtn = document.getElementById('filterBtn');
  const resetFilterBtn = document.getElementById('resetFilterBtn');
  const resetTableBtn = document.getElementById('resetTableBtn');
  if (filterBtn) filterBtn.addEventListener('click', filterByDateRange);
  if (resetFilterBtn) resetFilterBtn.addEventListener('click', resetDateFilter);
  if (resetTableBtn) resetTableBtn.addEventListener('click', resetTable);
}

function resetTable() {
  const tableTitle = document.querySelector('.bg-gray-50 h3');
  if (tableTitle) tableTitle.textContent = '📋 รายการคำร้องขอลา';
  displayHRTable(leaveData);
}

function resetDateFilter() {
  const s = document.getElementById('startDateFilter');
  const e = document.getElementById('endDateFilter');
  if (s) s.value = '';
  if (e) e.value = '';
  document.getElementById('dateRangeResults').classList.add('hidden');
  updateHRSummary(leaveData);
  displayHRTable(leaveData);
}

function filterByDateRange() {
  const startDate = document.getElementById('startDateFilter').value;
  const endDate = document.getElementById('endDateFilter').value;

  if (!startDate || !endDate) { alert('กรุณาเลือกวันที่เริ่มลาและวันที่สิ้นสุดการลา'); return; }
  if (new Date(startDate) > new Date(endDate)) { alert('วันที่เริ่มลาต้องไม่เกินวันที่สิ้นสุดการลา'); return; }

  const filtered = leaveData.filter(item => {
    if (!item.startDate || !item.endDate) return false;
    const leaveStart = new Date(item.startDate);
    const leaveEnd = new Date(item.endDate);
    const filterStart = new Date(startDate);
    const filterEnd = new Date(endDate);
    return (leaveStart <= filterEnd && leaveEnd >= filterStart);
  });

  updateDateRangeResults(filtered, startDate, endDate);

  const tableTitle = document.querySelector('.bg-gray-50 h3');
  if (tableTitle) tableTitle.textContent = `📋 รายการคำร้องขอลาที่กรองแล้ว (${filtered.length} รายการ)`;

  displayHRTable(filtered);
  const resultBox = document.getElementById('dateRangeResults');
  resultBox.classList.remove('hidden');
  resultBox.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function updateDateRangeResults(data) {
  const total = data.length;
  const pending = data.filter(i => i.status === 'pending').length;
  const approved = data.filter(i => i.status === 'approved').length;
  const rejected = data.filter(i => i.status === 'rejected').length;

  const set = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
  set('rangeTotal', total);
  set('rangePending', pending);
  set('rangeApproved', approved);
  set('rangeRejected', rejected);
}

function updateHRSummary(data) {
  const pending = data.filter(i => i.status === 'pending').length;
  const approved = data.filter(i => i.status === 'approved').length;
  const rejected = data.filter(i => i.status === 'rejected').length;
  const total = data.length;

  document.getElementById('pendingCount').textContent = pending;
  document.getElementById('approvedCount').textContent = approved;
  document.getElementById('rejectedCount').textContent = rejected;
  document.getElementById('totalCount').textContent = total;
}

function displayHRTable(data) {
  const tbody = document.getElementById('hrTableBody');
  if (!tbody) return;
  tbody.innerHTML = '';

  data.forEach(item => {
    const row = document.createElement('tr');
    
    // 🔽 [แก้ไข] เพิ่ม odd:bg-white even:bg-gray-50 (สลับสี) และ hover:bg-blue-50 (สีฟ้าอ่อนตอนชี้)
    row.className = 'odd:bg-white even:bg-gray-50 hover:bg-blue-50 transition-colors'; 
    
    // 🔽 [แก้ไข] ปรับ Padding (px-6 py-4) ใน <td> ทั้งหมด
    row.innerHTML = `
      <td class="px-6 py-4 text-sm font-medium text-gray-900">${item.employeeId || '-'}</td>
      <td class="px-6 py-4 text-sm text-gray-900">${item.fullName || '-'}</td>
      <td class="px-6 py-4 text-sm text-gray-600">${item.department || '-'}</td>
      <td class="px-6 py-4 text-sm">
        <div class="font-medium text-blue-600">${item.leaveType || '-'}</div>
        <div class="text-xs text-gray-500 mt-1">คลิกแถวเพื่อดูรายละเอียด</div>
      </td>

      <td class="px-6 py-4 text-sm text-gray-600">${item.halfDayDetail || '-'}</td>

      <td class="px-6 py-4 text-sm text-gray-700 max-w-xs cursor-pointer hover:bg-blue-100 transition-colors"
          onclick="showLeaveDetail('${item.id || item.employeeId}')">
        <div class="truncate" title="${item.reason || '-'}">
          ${item.reason && item.reason.length > 40 ? item.reason.substring(0, 40) + '...' : item.reason || '-'}
        </div>
        <div class="text-xs text-blue-500 mt-1">คลิกเพื่อดูเต็ม</div>
      </td>
      <td class="px-6 py-4 text-sm text-gray-900">
        <div class="space-y-1">
          <div>${item.startDate ? formatDate(item.startDate) : '-'}</div>
          <div class="text-xs text-gray-500">ถึง ${item.endDate ? formatDate(item.endDate) : '-'}</div>
        </div>
      </td>
      <td class="px-6 py-4 text-sm font-medium text-purple-600">
        ${item.startDate && item.endDate ? calculateLeaveDays(item.startDate, item.endDate) + ' วัน' : '-'}
      </td>
      <td class="px-6 py-4">
        <span class="px-3 py-1 text-xs font-medium rounded-full ${getStatusClass(item.status)}">
          ${getStatusText(item.status)}
        </span>
      </td>
       <td class="px-6 py-4 text-sm text-gray-700">${item.remark || '-'}</td>
    `;
    tbody.appendChild(row);
  });
}

function showStatusDetail(status) {
  let filtered = [];
  let title = '';
  switch (status) {
    case 'pending':  filtered = leaveData.filter(i => i.status === 'pending'); title = '🟡 รายการรอการอนุมัติ'; break;
    case 'approved': filtered = leaveData.filter(i => i.status === 'approved'); title = '🟢 รายการที่อนุมัติแล้ว'; break;
    case 'rejected': filtered = leaveData.filter(i => i.status === 'rejected'); title = '🔴 รายการที่ไม่อนุมัติ'; break;
    case 'all':      filtered = leaveData; title = '📋 รายการทั้งหมด'; break;
  }
  const tableTitle = document.querySelector('.bg-gray-50 h3');
  if (tableTitle) tableTitle.textContent = `${title} (${filtered.length} รายการ)`;
  displayHRTable(filtered);
  document.querySelector('.bg-gray-50').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// =========================
/** Detail modals */
// =========================
function showStatusLeaveDetail(employeeId) {
  const rows = document.querySelectorAll('#statusTableBody tr');
  let picked = null;
  rows.forEach(r => {
    const idCell = r.children?.[0];
    if (idCell && idCell.textContent.trim() === employeeId && !picked) {
      picked = {
        employeeId: idCell.textContent.trim(),
        fullName: r.children?.[1]?.textContent.trim() || '-',
        department: r.children?.[2]?.textContent.trim() || '-',
        leaveType: r.children?.[3]?.querySelector('.font-medium')?.textContent.trim() || '-',
        reason: r.children?.[4]?.querySelector('.truncate')?.getAttribute('title')
                || r.children?.[4]?.querySelector('.truncate')?.textContent.trim() || '-',
        startDate: r.children?.[5]?.querySelector('div')?.textContent.trim() || '-',
        endDate: (r.children?.[5]?.querySelector('.text-xs')?.textContent || '').replace('ถึง ','').trim(),
        submitDate: r.children?.[6]?.querySelector('.font-medium')?.textContent.trim() || '-',
        submitTime: r.children?.[6]?.querySelector('.text-xs')?.textContent.trim() || '-',
        status: r.children?.[8]?.querySelector('span')?.textContent.trim() || '-'
      };
    }
  });
  if (!picked) { alert('ไม่พบข้อมูลการลา'); return; }

  const modal = document.getElementById('statusDetailModal');
  const modalTitle = document.getElementById('modalTitle');
  const modalContent = document.getElementById('modalContent');

  modalTitle.textContent = `รายละเอียดการลาของ ${picked.fullName}`;
  modalContent.innerHTML = `
    <div class="bg-white p-6 rounded-xl border border-gray-200">
      <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div class="space-y-4">
          <div><p class="text-sm font-medium text-gray-600">รหัสพนักงาน</p>
            <p class="text-lg font-semibold text-gray-900">${picked.employeeId}</p></div>
          <div><p class="text-sm font-medium text-gray-600">ชื่อ-นามสกุล</p>
            <p class="text-lg font-semibold text-gray-900">${picked.fullName}</p></div>
          <div><p class="text-sm font-medium text-gray-600">แผนก</p>
            <p class="text-lg font-semibold text-gray-900">${picked.department}</p></div>
          <div><p class="text-sm font-medium text-gray-600">ประเภทการลา</p>
            <p class="text-lg font-semibold text-blue-600">${picked.leaveType}</p></div>
        </div>
        <div class="space-y-4">
          <div><p class="text-sm font-medium text-gray-600">วันที่เริ่มลา</p>
            <p class="text-lg font-semibold text-gray-900">${picked.startDate}</p></div>
          <div><p class="text-sm font-medium text-gray-600">วันที่สิ้นสุดการลา</p>
            <p class="text-lg font-semibold text-gray-900">${picked.endDate}</p></div>
          <div><p class="text-sm font-medium text-gray-600">วันที่ยื่นคำร้อง</p>
            <p class="text-lg font-semibold text-green-600">${picked.submitDate}</p>
            <p class="text-sm text-gray-500">${picked.submitTime}</p></div>
          <div><p class="text-sm font-medium text-gray-600">สถานะ</p>
            <span class="px-4 py-2 text-sm font-medium rounded-full ${getStatusClass(mapStatusToEnglish(picked.status))}">
              ${picked.status}
            </span></div>
        </div>
      </div>
      <div class="mt-6">
        <p class="text-sm font-medium text-gray-600 mb-2">เหตุผลการลา</p>
        <div class="bg-gray-50 p-4 rounded-lg border">
          <p class="text-gray-900">${picked.reason}</p>
        </div>
      </div>
    </div>
  `;
  modal.classList.remove('hidden');
  modal.classList.add('flex');
}

function showLeaveDetail(itemId) {
  const item = leaveData.find(leave => (leave.id && leave.id === itemId) || leave.employeeId === itemId);
  if (!item) { alert('ไม่พบข้อมูลการลา'); return; }

  const modal = document.getElementById('statusDetailModal');
  const modalTitle = document.getElementById('modalTitle');
  const modalContent = document.getElementById('modalContent');

  modalTitle.textContent = `รายละเอียดการลาของ ${item.fullName || item.employeeId}`;
  modalContent.innerHTML = `
    <div class="bg-white p-6 rounded-xl border border-gray-200">
      <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div class="space-y-4">
          <div><p class="text-sm font-medium text-gray-600">รหัสพนักงาน</p>
            <p class="text-lg font-semibold text-gray-900">${item.employeeId || '-'}</p></div>
          <div><p class="text-sm font-medium text-gray-600">ชื่อ-นามสกุล</p>
            <p class="text-lg font-semibold text-gray-900">${item.fullName || '-'}</p></div>
          <div><p class="text-sm font-medium text-gray-600">แผนก</p>
            <p class="text-lg font-semibold text-gray-900">${item.department || '-'}</p></div>
          <div><p class="text-sm font-medium text-gray-600">ตำแหน่ง</p>
            <p class="text-lg font-semibold text-gray-900">${item.position || '-'}</p></div>
          <div><p class="text-sm font-medium text-gray-600">อีเมล</p>
            <p class="text-lg font-semibold text-blue-600">${item.email || '-'}</p></div>
          <div><p class="text-sm font-medium text-gray-600">เบอร์โทรติดต่อ</p>
            <p class="text-lg font-semibold text-gray-900">${item.phone || '-'}</p></div>
        </div>
        <div class="space-y-4">
          <div><p class="text-sm font-medium text-gray-600">ประเภทการลา</p>
            <p class="text-lg font-semibold text-blue-600">${item.leaveType || '-'}</p></div>
          <div><p class="text-sm font-medium text-gray-600">วันที่เริ่มลา</p>
            <p class="text-lg font-semibold text-gray-900">${item.startDate ? formatDate(item.startDate) : '-'}</p></div>
          <div><p class="text-sm font-medium text-gray-600">วันที่สิ้นสุดการลา</p>
            <p class="text-lg font-semibold text-gray-900">${item.endDate ? formatDate(item.endDate) : '-'}</p></div>
          <div><p class="text-sm font-medium text-gray-600">จำนวนวันลา</p>
            <p class="text-lg font-semibold text-purple-600">${item.startDate && item.endDate ? calculateLeaveDays(item.startDate, item.endDate) : '-'} วัน</p></div>
          <div><p class="text-sm font-medium text-gray-600">สถานะ</p>
            <span class="px-4 py-2 text-sm font-medium rounded-full ${getStatusClass(item.status)}">
              ${getStatusText(item.status)}
            </span></div>
          <div><p class="text-sm font-medium text-gray-600">วันที่ส่งคำร้อง</p>
            <p class="text-lg font-semibold text-green-600">${item.timestamp ? formatDate(item.timestamp) : '-'}</p>
            <p class="text-sm text-gray-500">${item.timestamp ? formatTime(item.timestamp) : ''}</p></div>
        </div>
      </div>

      <div class="mt-6">
        <p class="text-sm font-medium text-gray-600 mb-2">เหตุผลการลา</p>
        <div class="bg-gray-50 p-4 rounded-lg border">
          <p class="text-gray-900">${item.reason || '-'}</p>
        </div>
      </div>

      ${item.imageUrl ? `
        <div class="mt-6">
          <p class="text-sm font-medium text-gray-600 mb-3">เอกสารแนบ</p>
          <div class="bg-gray-50 p-4 rounded-lg border">
            <a href="${item.imageUrl}" target="_blank" rel="noopener noreferrer"
               class="inline-flex items-center px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors">
              📎 ดูเอกสารแนบ
            </a>
            <p class="text-xs text-gray-500 mt-2">คลิกเพื่อเปิดในแท็บใหม่</p>
          </div>
        </div>` : ''}

      ${item.approvedBy ? `
        <div class="mt-6 bg-green-50 p-4 rounded-lg border border-green-200">
          <p class="text-sm font-medium text-green-800 mb-2">ข้อมูลการอนุมัติ</p>
          <p class="text-green-700">อนุมัติโดย: ${item.approvedBy}</p>
          <p class="text-green-700">วันที่อนุมัติ: ${item.approvedDate ? formatDateTime(item.approvedDate) : '-'}</p>
        </div>` : ''}
    </div>
  `;
  modal.classList.remove('hidden');
  modal.classList.add('flex');
}

document.getElementById('closeDetailModal').addEventListener('click', () => {
  const modal = document.getElementById('statusDetailModal');
  modal.classList.add('hidden');
  modal.classList.remove('flex');
});

// =========================
/** Utils */
// =========================
function calculateLeaveDays(startDate, endDate) {
  if (!startDate || !endDate) return 0;
  const start = new Date(startDate);
  const end = new Date(endDate);
  const ms = end.getTime() - start.getTime();
  const days = Math.ceil(ms / (1000 * 60 * 60 * 24)) + 1; // include both dates
  return days > 0 ? days : 0;
}

function getStatusClass(status) {
  const s = (typeof status === 'string' && status.includes('อนุมัติ')) ? mapStatusToEnglish(status) : status;
  switch (s) {
    case 'pending':
    case 'รอการอนุมัติ': return 'bg-yellow-100 text-yellow-800';
    case 'approved':
    case 'อนุมัติ':      return 'bg-green-100 text-green-800';
    case 'rejected':
    case 'ไม่อนุมัติ':   return 'bg-red-100 text-red-800';
    default:              return 'bg-gray-100 text-gray-800';
  }
}
function getStatusText(status) {
  switch (status) {
    case 'pending':  return 'รอการอนุมัติ';
    case 'approved': return 'อนุมัติ';
    case 'rejected': return 'ไม่อนุมัติ';
    default:         return 'ไม่ทราบสถานะ';
  }
}
function formatDate(s) {
  if (!s) return '';
  const d = new Date(s);
  return d.toLocaleDateString('th-TH', { year: 'numeric', month: 'short', day: 'numeric' });
}
function formatDateTime(s) {
  if (!s) return '';
  const d = new Date(s);
  return d.toLocaleDateString('th-TH', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}
function formatTime(s) {
  if (!s) return '';
  const d = new Date(s);
  return d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
}
function mapStatusToEnglish(thai) {
  switch (thai) {
    case 'รอการอนุมัติ': return 'pending';
    case 'อนุมัติ':      return 'approved';
    case 'ไม่อนุมัติ':   return 'rejected';
    default:             return 'pending';
  }
}

// อัปเดตสถานะ (ตัวอย่างเรียกใช้)
// =========================
// ✅ ฟังก์ชันอัปเดตสถานะคำร้องขอลา (สำหรับ Manager และ HR)
// =========================
async function updateLeaveStatus(employeeId, timestamp, newStatus, clickedRow = null, reason = '') {
  console.log('🔵 updateLeaveStatus called with:', {
    employeeId: employeeId,
    timestamp: timestamp,
    newStatus: newStatus
  });

  // ตรวจสอบพารามิเตอร์
  if (!employeeId || !newStatus) {
    alert('ข้อมูลไม่ครบถ้วน: ต้องมี employeeId และ status');
    console.error('❌ Missing required parameters:', { employeeId, timestamp, newStatus });
    return;
  }

  // ค้นหาข้อมูลจาก DOM (Manager Dashboard)
  const managerTableBody = document.getElementById('managerTableBody');
  const allRows = managerTableBody ? managerTableBody.querySelectorAll('tr') : [];
  let targetItem = null;

  if (clickedRow) { // <-- ตรวจสอบว่ามี row ส่งมาจาก listener หรือไม่
    console.log('✅ Found row data directly from event listener');
    targetItem = {
      employeeId: clickedRow.cells[0]?.textContent.trim() || employeeId,
      fullName: clickedRow.cells[1]?.textContent.trim() || '-',
      leaveType: clickedRow.cells[2]?.textContent.trim() || '-',
      startDate: clickedRow.cells[4]?.textContent.trim() || '-',
      timestamp: timestamp
    };
  } else {
    // Fallback: ถ้าไม่มี row ส่งมา ให้ใช้ logic เดิม (ที่อาจจะบั๊ก)
    console.warn('⚠️ No clickedRow passed to updateLeaveStatus, using old search logic...');
    const managerTableBody = document.getElementById('managerTableBody');
    const allRows = managerTableBody ? managerTableBody.querySelectorAll('tr') : [];
    if (allRows.length > 0) {
      console.log(`🔍 Searching in ${allRows.length} rows...`);
      for (const row of allRows) {
        const rowEmpId = row.cells[0]?.textContent.trim();
        // *** แก้ logic ค้นหาเดิมให้ถูกต้อง โดยเช็ก timestamp จากปุ่มใน row ***
        const btnTimestamp = row.querySelector('.js-approve-btn')?.dataset.timestamp;
        
        if (rowEmpId === employeeId.trim() && btnTimestamp === timestamp) {
            targetItem = {
              employeeId: rowEmpId,
              fullName: row.cells[1]?.textContent.trim() || '-',
              leaveType: row.cells[2]?.textContent.trim() || '-',
              startDate: row.cells[4]?.textContent.trim() || '-',
              timestamp: timestamp
            };
            console.log('✅ Found matching row via fallback logic:', targetItem);
            break; // เจอแล้ว หยุดเลย
        }
      }
    }
  }

  // ถ้าไม่เจอใน DOM ให้ลองค้นจาก leaveData (HR Dashboard)
  if (!targetItem && typeof leaveData !== 'undefined' && leaveData.length > 0) {
    console.log('🔍 Searching in leaveData...');
    targetItem = leaveData.find(item => 
      (item.id && item.id === employeeId) || 
      (item.employeeId && item.employeeId.trim() === employeeId.trim())
    );
    
    if (targetItem) {
      console.log('✅ Found in leaveData:', targetItem);
    }
  }

  // ถ้ายังไม่เจอ
  if (!targetItem) {
    console.error('❌ Leave record not found for:', employeeId);
    alert(`ไม่พบข้อมูลคำร้องขอลาของรหัสพนักงาน: ${employeeId}\n\nกรุณารีเฟรชหน้าแล้วลองใหม่อีกครั้ง`);
    return;
  }

  // ยืนยันการอนุมัติ/ไม่อนุมัติ
  const statusText = newStatus === 'approved' ? 'อนุมัติ' : (newStatus === 'rejected' ? 'ไม่อนุมัติ' : 'อัปเดต');
  const confirmMsg = `คุณต้องการ${statusText}คำร้องขอลาหรือไม่?\n\n` +
                     `รหัสพนักงาน: ${targetItem.employeeId}\n` +
                     `ชื่อ: ${targetItem.fullName}\n` +
                     `ประเภท: ${targetItem.leaveType || '-'}`;
  
  if (!confirm(confirmMsg)) {
    console.log('⚠️ User cancelled the action');
    return;
  }

  // ส่งข้อมูลไปยัง Apps Script
  try {
    const formData = new FormData();
    formData.append('action', 'updateLeaveStatus');
    formData.append('employeeId', employeeId.trim());
    formData.append('timestamp', timestamp || new Date().toISOString());
    formData.append('status', newStatus);
    formData.append('approvedBy', 'Manager');
    formData.append('approvedDate', new Date().toISOString());
    formData.append('remark', reason); // <-- ใช้ตัวแปร reason ที่รับมา

    console.log('📤 Sending to Apps Script:', {
      action: 'updateLeaveStatus',
      employeeId: employeeId.trim(),
      timestamp: timestamp || 'auto-generated',
      status: newStatus,
      remark: reason // <-- เพิ่ม remark ใน log
    });

    // แสดง Loading
    const loadingMsg = document.createElement('div');
    loadingMsg.id = 'updateLoadingMsg';
    loadingMsg.className = 'fixed top-4 right-4 bg-blue-500 text-white px-6 py-3 rounded-lg shadow-lg z-50';
    loadingMsg.innerHTML = `
      <div class="flex items-center gap-3">
        <div class="animate-spin rounded-full h-5 w-5 border-b-2 border-white"></div>
        <span>กำลัง${statusText}...</span>
      </div>
    `;
    document.body.appendChild(loadingMsg);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 30000);

    const response = await fetch(SCRIPT_URL, {
      method: 'POST',
      body: formData,
      signal: controller.signal
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }

    const result = await response.json();
    console.log('📥 Response from Apps Script:', result);

    loadingMsg.remove();

    if (result.success) {
      const successMsg = document.createElement('div');
      successMsg.className = 'fixed top-4 right-4 bg-green-500 text-white px-6 py-3 rounded-lg shadow-lg z-50';
      successMsg.innerHTML = `
        <div class="flex items-center gap-3">
          <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"></path>
          </svg>
          <span>${statusText}คำร้องเรียบร้อยแล้ว</span>
        </div>
      `;
      document.body.appendChild(successMsg);
      
      setTimeout(() => successMsg.remove(), 3000);

      console.log('✅ Leave status updated successfully');

      if (typeof loadManagerData === 'function' && managerTableBody) {
        console.log('🔄 Reloading Manager data...');
        await loadManagerData();
      } else if (typeof loadHRData === 'function') {
        console.log('🔄 Reloading HR data...');
        await loadHRData();
      } else {
        console.log('⚠️ No reload function found, refreshing page...');
        setTimeout(() => location.reload(), 1500);
      }

    } else {
      throw new Error(result.message || 'ไม่สามารถอัปเดตสถานะได้');
    }

  } catch (error) {
    console.error('❌ Error updating leave status:', error);
    
    const loadingMsg = document.getElementById('updateLoadingMsg');
    if (loadingMsg) loadingMsg.remove();

    let errorMessage = 'เกิดข้อผิดพลาดในการอัปเดตสถานะ\n\n';
    
    if (error.name === 'AbortError') {
      errorMessage += 'การเชื่อมต่อใช้เวลานานเกินไป กรุณาลองใหม่อีกครั้ง';
    } else if (error.message) {
      errorMessage += error.message;
    } else {
      errorMessage += 'ไม่ทราบสาเหตุ กรุณาตรวจสอบ Console';
    }

    alert(errorMessage);

    const errorMsg = document.createElement('div');
    errorMsg.className = 'fixed top-4 right-4 bg-red-500 text-white px-6 py-3 rounded-lg shadow-lg z-50';
    errorMsg.innerHTML = `
      <div class="flex items-center gap-3">
        <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"></path>
        </svg>
        <span>เกิดข้อผิดพลาด</span>
      </div>
    `;
    document.body.appendChild(errorMsg);
    
    setTimeout(() => errorMsg.remove(), 5000);
  }
}
// =========================
/** Initializers */
// =========================


// ตั้งค่า min date + วันที่ยื่นคำร้อง + โหมดลาย้อนหลัง
(function initDates() {
  const todayISO = new Date().toISOString().split('T')[0];
  const startInput = document.getElementById('startDate');
  const endInput = document.getElementById('endDate');
  const submitDate = document.getElementById('submitDate');
  const backdatedChk = document.getElementById('isBackdated');
  const backdatedHint = document.getElementById('backdatedHint');

  // ค่าตั้งต้น: ไม่ย้อนหลัง -> จำกัดวันที่เป็นวันนี้ขึ้นไป
  if (startInput) startInput.min = todayISO;
  if (endInput) endInput.min = todayISO;
  if (submitDate) submitDate.value = new Date().toLocaleDateString('th-TH', { year: 'numeric', month: 'long', day: 'numeric' });

  if (startInput && endInput) {
    startInput.addEventListener('change', (e) => (endInput.min = e.target.value));
  }

  // โหมด "ลาย้อนหลัง"
  if (backdatedChk) {
    backdatedChk.addEventListener('change', () => {
      if (backdatedChk.checked) {
        // ยกเลิกข้อจำกัด min เพื่อเลือกย้อนหลังได้
        startInput.removeAttribute('min');
        endInput.removeAttribute('min');
        if (backdatedHint) backdatedHint.classList.remove('hidden');
      } else {
        // กลับไปจำกัดเป็นวันนี้ขึ้นไป
        startInput.min = todayISO;
        // ถ้ามีวันที่เริ่มแล้ว ให้ end ไม่ต่ำกว่าวันเริ่ม
        endInput.min = startInput.value ? startInput.value : todayISO;
        if (backdatedHint) backdatedHint.classList.add('hidden');
      }
    });
  }
})();


// Autofill employee data by EmployeeID
(function initEmployeeAutofill() {
  const employeeIdInput = document.getElementById('employeeId');
  if (!employeeIdInput) return;

  const fullNameInput = document.getElementById('fullName');
  const departmentInput = document.getElementById('department');
  const positionInput = document.getElementById('position');
  const emailInput = document.getElementById('email');
  const phoneInput = document.getElementById('phone');

  const clearEmployeeFields = () => {
    if (fullNameInput) fullNameInput.value = '';
    if (departmentInput) departmentInput.value = '';
    if (positionInput) positionInput.value = '';
    if (emailInput) {
      emailInput.value = '';
      emailInput.readOnly = false;
      emailInput.classList.remove('bg-gray-100', 'cursor-not-allowed');
    }
    if (phoneInput) phoneInput.value = '';
  };

  employeeIdInput.addEventListener('blur', async () => {
    const empId = employeeIdInput.value.trim().toUpperCase();
    employeeIdInput.value = empId;
    if (!empId) { clearEmployeeFields(); return; }

    employeeIdInput.classList.add('ring-2', 'ring-blue-500');
    try {
      const url = `${SCRIPT_URL_FOR_FETCH}?action=getEmployeeData&employeeId=${encodeURIComponent(empId)}`;
      const response = await fetch(url);
      if (!response.ok) throw new Error('Network response was not ok.');
      const result = await response.json();

      if (result.success && result.data) {
        if (fullNameInput) fullNameInput.value = result.data.fullName || '';
        if (departmentInput) departmentInput.value = result.data.department || '';
        if (positionInput) positionInput.value = result.data.position || '';
        if (emailInput) {
          emailInput.value = result.data.email || '';
          emailInput.readOnly = true;
          emailInput.classList.add('bg-gray-100', 'cursor-not-allowed');
        }
        if (phoneInput) phoneInput.value = result.data.phone || '';
      } else {
        alert(result.message || 'ไม่พบข้อมูลพนักงานรหัสนี้');
        clearEmployeeFields();
      }
    } catch (err) {
      console.error('Error fetching employee info:', err);
      alert('เกิดข้อผิดพลาดในการดึงข้อมูลพนักงาน');
      clearEmployeeFields();
    } finally {
      employeeIdInput.classList.remove('ring-2', 'ring-blue-500');
    }
  });
})();

// ปุ่มค้นหายอดวันลาใน HR Dashboard (ค้นหาจากรหัสพนักงาน)
const balanceSearchBtn = document.getElementById('balanceSearchBtn');
if (balanceSearchBtn) {
  balanceSearchBtn.addEventListener('click', async () => {
    const empId = document.getElementById('balanceEmployeeId').value.trim();
    const resultBox = document.getElementById('leaveBalanceResult');
    const noResultBox = document.getElementById('leaveBalanceNoResult');
    if (!empId) { alert('กรุณาใส่รหัสพนักงาน'); return; }

    try {
      const response = await fetch(`${SCRIPT_URL}?action=getLeaveBalance&employeeId=${encodeURIComponent(empId)}`);
      const result = await response.json();

      if (result.success && result.data) {
        resultBox.classList.remove('hidden');
        noResultBox.classList.add('hidden');

        document.getElementById('personalLeaveBalance').textContent = result.data.personalLeave ?? '-';
        document.getElementById('sickLeaveBalance').textContent     = result.data.sickLeave ?? '-';
         
          setEmpTypeLabels(result.data.empType); // ปรับข้อความลากิจ/ลาป่วยอัตโนมัติตามรหัสพนักงาน

        // ✅ ตั้งค่าฟิลด์ใหม่
        document.getElementById('displayEmployeeId').textContent = result.data.employeeId;
        const nameEl = document.getElementById('displayFullName');
        const posEl  = document.getElementById('displayPosition');
        const depEl  = document.getElementById('displayDepartment');
        if (nameEl) nameEl.textContent = result.data.fullName || '-';
        if (posEl)  posEl.textContent  = result.data.position || '-';
        if (depEl)  depEl.textContent  = result.data.department || '-';

      } else {
        resultBox.classList.add('hidden');
        noResultBox.classList.remove('hidden');
      }
    } catch (err) {
      console.error(err);
      alert('เกิดข้อผิดพลาดในการดึงข้อมูล');
    }
  });


  function setEmpTypeLabels(empType) {
  const colPersonal = document.getElementById('colPersonalLabel');
  const colSick = document.getElementById('colSickLabel');
  const lblPersonal = document.getElementById('labelPersonal');
  const lblSick = document.getElementById('labelSick');

  const isCM = String(empType || '').toUpperCase() === 'CM';

  const personalText = isCM ? 'จำนวนการลา' : 'ลากิจคงเหลือ';
  const sickText = isCM ? 'จำนวนการลาคงเหลือ' : 'ลาป่วยคงเหลือ';

  if (colPersonal) colPersonal.textContent = personalText;
  if (colSick) colSick.textContent = sickText;
  if (lblPersonal) lblPersonal.textContent = personalText;
  if (lblSick) lblSick.textContent = sickText;
}

// =========================
// Employee list (Summary) -> render & click
// =========================
window.loadEmployeeList = async function loadEmployeeList() {
  const tbody = document.getElementById('employeeListBody');
  if (!tbody) return;

  const empTypeSel = document.getElementById('empTypeListPicker');
  const empType = (empTypeSel?.value || '').toUpperCase(); // 'WC' หรือ 'CM'

  setEmpTypeLabels(empType); // ✅ ใส่ตรงนี้! อัปเดตหัวคอลัมน์และป้ายกำกับให้ตรงกับประเภท

  tbody.innerHTML = `<tr><td colspan="4" class="px-4 py-4 text-sm text-gray-500">กำลังโหลด...</td></tr>`;
  try {
    const url = `${SCRIPT_URL}?action=listEmployees${empType ? `&empType=${encodeURIComponent(empType)}` : ''}`;
    const res = await fetch(url);
    const result = await res.json();
    if (!result.success) throw new Error(result.message || 'โหลดรายชื่อไม่สำเร็จ');
    const items = result.data || [];
    renderEmployeeList(items);
    wireEmployeeListSearch?.(items);
  } catch (e) {
    console.error(e);
    tbody.innerHTML = `<tr><td colspan="4" class="px-4 py-4 text-sm text-red-600">โหลดรายชื่อไม่สำเร็จ</td></tr>`;
  }
};


const empTypeListPicker = document.getElementById('empTypeListPicker');
if (empTypeListPicker) {
  empTypeListPicker.addEventListener('change', () => {
    setEmpTypeLabels(empTypeListPicker.value); // ✅ เปลี่ยนชื่อคอลัมน์ตามประเภท
  loadEmployeeList();                        // ✅ โหลดข้อมูลใหม่
  });
}




window.renderEmployeeList = function renderEmployeeList(items) {
  const tbody = document.getElementById('employeeListBody');
  if (!tbody) return;
  if (!items.length) {
    tbody.innerHTML = `<tr><td colspan="3" class="px-4 py-4 text-sm text-gray-500">ไม่มีข้อมูลพนักงาน</td></tr>`;
    return;
  }
  tbody.innerHTML = '';
  items.forEach(it => {
    const tr = document.createElement('tr');
    tr.className = 'hover:bg-purple-50 cursor-pointer transition-colors';
    tr.innerHTML = `
      <td class="px-4 py-3 text-sm font-medium text-blue-700 underline">${it.employeeId}</td>
      <td class="px-4 py-3 text-sm text-gray-900">${it.fullName ?? '-'}</td> <!-- ✅ ชื่อพนักงาน -->
      <td class="px-4 py-3 text-sm text-blue-600">${it.personalLeave ?? '-'}</td>
      <td class="px-4 py-3 text-sm text-green-600">${it.sickLeave ?? '-'}</td>
    `;
    tr.addEventListener('click', () => showBalanceForEmployee(it));
    tbody.appendChild(tr);
  });
}

window.wireEmployeeListSearch = function wireEmployeeListSearch(allItems) {
  const input = document.getElementById('employeeListSearch');
  if (!input) return;
  input.oninput = () => {
    const q = input.value.trim().toLowerCase();
    const filtered = !q ? allItems : allItems.filter(it =>
      (it.employeeId || '').toLowerCase().includes(q) ||
      (it.fullName || '').toLowerCase().includes(q)
    );
    renderEmployeeList(filtered);
  };
}

window.showBalanceForEmployee = async function showBalanceForEmployee(item) {
  const resultBox   = document.getElementById('leaveBalanceResult');
  const noResultBox = document.getElementById('leaveBalanceNoResult');
  try {
    // ใช้ empType จากรายการ (Apps Script ใส่มาให้แล้ว) ตรง sheet ที่โหลดอยู่
    const empType = (item.empType || '').toUpperCase(); // 'WC' หรือ 'CM'
    const url = `${SCRIPT_URL}?action=getLeaveBalance&employeeId=${encodeURIComponent(item.employeeId)}${empType ? `&empType=${encodeURIComponent(empType)}` : ''}`;
    const res = await fetch(url);
    const data = await res.json();

    if (data.success && data.data) {
      noResultBox?.classList.add('hidden');
      resultBox?.classList.remove('hidden');

      document.getElementById('displayEmployeeId').textContent = data.data.employeeId;

      const nameEl = document.getElementById('displayFullName');
      const posEl  = document.getElementById('displayPosition');
      const depEl  = document.getElementById('displayDepartment');
      if (nameEl) nameEl.textContent = data.data.fullName || item.fullName || '-';
      if (posEl)  posEl.textContent  = data.data.position || item.position || '-';
      if (depEl)  depEl.textContent  = data.data.department || item.department || '-';

      document.getElementById('personalLeaveBalance').textContent = data.data.personalLeave ?? item.personalLeave ?? '-';
      document.getElementById('sickLeaveBalance').textContent     = data.data.sickLeave ?? item.sickLeave ?? '-';

      resultBox?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else {
      resultBox?.classList.add('hidden');
      noResultBox?.classList.remove('hidden');
    }
  } catch (err) {
    console.error(err);
    alert('ดึงข้อมูลวันลาคงเหลือล้มเหลว');
  }
};

function setEmpTypeLabels(empType) {
  const colPersonal = document.getElementById('colPersonalLabel');
  const colSick = document.getElementById('colSickLabel');
  const lblPersonal = document.getElementById('labelPersonal');
  const lblSick = document.getElementById('labelSick');
  const balanceLblPersonal = document.getElementById('balanceLabelPersonal');
  const balanceLblSick = document.getElementById('balanceLabelSick');

  const isCM = String(empType || '').toUpperCase() === 'CM';
  const personalText = isCM ? 'จำนวนการลา' : 'ลากิจคงเหลือ';
  const sickText = isCM ? 'จำนวนการลาคงเหลือ' : 'ลาป่วยคงเหลือ';

  if (colPersonal) colPersonal.textContent = personalText;
  if (colSick) colSick.textContent = sickText;
  if (lblPersonal) lblPersonal.textContent = personalText;
  if (lblSick) lblSick.textContent = sickText;
  if (balanceLblPersonal) balanceLblPersonal.textContent = personalText;
  if (balanceLblSick) balanceLblSick.textContent = sickText;
}





}

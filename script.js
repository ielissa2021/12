/**
 * ==========================================================================
 * '기록을 담다' 다이어리 웹앱 코어 스크립트 (script.js)
 * Firebase 10.x SDK CDN과 로컬 데모(LocalStorage) 기능을 모두 갖춘 하이브리드 어플리케이션
 * ==========================================================================
 */

// Firebase 모듈 SDK CDN에서 직접 불러오기 (GitHub Pages에서 컴파일 없이 구동 가능)
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { 
  getFirestore, 
  collection, 
  addDoc, 
  getDocs, 
  doc, 
  updateDoc, 
  deleteDoc, 
  query, 
  orderBy,
  serverTimestamp 
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { 
  getStorage, 
  ref, 
  uploadBytes, 
  getDownloadURL, 
  deleteObject 
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-storage.js";

/**
 * 1. Firebase 구성 설정 (가이드에서 제공된 플레이스홀더 형식 유지)
 * 사용자가 여기에 본인의 실제 Firebase 프로퍼티들을 기재하면,
 * 기존 동작 코드 수정 없이 실시간 클라우드 DB 연동으로 즉시 마이그레이션됩니다.
 */
const firebaseConfig = {
  apiKey: "여기에 입력",
  authDomain: "여기에 입력",
  projectId: "여기에 입력",
  storageBucket: "여기에 입력",
  messagingSenderId: "여기에 입력",
  appId: "여기에 입력"
};

// 어플리케이션 상태 컨트롤러 변수들
let db = null;
let storage = null;
let isFirebaseActive = false; // Firebase 연동 여부 체크

// 글로벌 변수 (수정 및 파일 전송 관리)
let allRecords = []; // 가공할 원본 리스트 데이터
let currentEditId = null; // 수정 중일 시 카드 ID 보관
let selectedImageFile = null; // 전송할 첨부 이미지 파일 객체
let existingImageUrl = ""; // 기수정 모드에 로딩한 기등록 이미지 주소
let shouldRemoveExistingImage = false; // 이미지 삭제 플래그

// 기분 정보에 일치하는 디자인 테마별 이모지 및 클래스명 매핑테이블
const moodMeta = {
  "행복": { emoji: "😊", className: "happy", desc: "행복한 순간" },
  "평온": { emoji: "😌", className: "calm", desc: "평온한 여정" },
  "피곤": { emoji: "🥱", className: "tired", desc: "조금 지친 하루" },
  "슬픔": { emoji: "😢", className: "sad", desc: "비 속에 머문 시간" },
  "화남": { emoji: "😡", className: "angry", desc: "마음이 요동친 밤" }
};

/**
 * 2. Firebase 초기화 및 데모 모드 판단
 * 기본 설정값 "여기에 입력"이 남아있는지 감지하여 현명하게 로컬 가용 상태로 분기 처리
 */
function checkAndInitFirebase() {
  const statusBanner = document.getElementById("connection-status-banner");
  const statusText = document.getElementById("connection-status-text");

  const isPlaceholder = !firebaseConfig.apiKey || 
                        firebaseConfig.apiKey === "여기에 입력" || 
                        firebaseConfig.apiKey.trim() === "" ||
                        firebaseConfig.projectId === "여기에 입력";

  if (!isPlaceholder) {
    try {
      // 파이어베이스 핵심 허브 및 자원 개시
      const app = initializeApp(firebaseConfig);
      db = getFirestore(app);
      storage = getStorage(app);
      isFirebaseActive = true;

      // 상단 연결 안내 배너를 클라우드 온라인 모드로 변경
      statusBanner.classList.remove("demo-mode");
      statusBanner.classList.add("online-mode");
      statusText.innerHTML = `🌟 <strong>클라우드 실시간 모드</strong>로 전환되었습니다! 모든 기록이 안전하게 Firebase 클라우드 DB에 동기화되는 중입니다.`;
      console.log("Firebase Database & Storage Cloud-Sync Engaged.");
    } catch (error) {
      console.error("Firebase 초기화 중 시스템 에러 복구:", error);
      setupDemoUI();
    }
  } else {
    setupDemoUI();
  }
}

// 오프라인 데모 상황 가이드 UI 상태 유지
function setupDemoUI() {
  isFirebaseActive = false;
  console.log("Welcome to Local Demo Mode. Records will persist locally in browser LocalStorage.");
}

/**
 * 3. 데이터 입출력 트랜잭션 함수군 (Firebase / LocalStorage 하이브리드 지원)
 */

// 데이터 목록 가져오기
async function fetchAllRecords() {
  if (isFirebaseActive) {
    try {
      // 'records' 컬렉션을 등록일자(createdAt) 기준 역순 정렬해서 조회
      const recordsCol = collection(db, "records");
      const q = query(recordsCol, orderBy("createdAt", "desc"));
      const snapshot = await getDocs(q);
      
      const records = [];
      snapshot.forEach(docSnap => {
        const data = docSnap.data();
        records.push({
          id: docSnap.id,
          date: data.date,
          title: data.title,
          mood: data.mood,
          content: data.content,
          imageUrl: data.imageUrl || "",
          createdAt: data.createdAt ? (data.createdAt.toDate ? data.createdAt.toDate().toISOString() : data.createdAt) : new Date().toISOString(),
          updatedAt: data.updatedAt ? (data.updatedAt.toDate ? data.updatedAt.toDate().toISOString() : data.updatedAt) : new Date().toISOString()
        });
      });
      return records;
    } catch (error) {
      console.error("Firestore에서 일기를 가져오는 과정에서 오류가 발생했습니다:", error);
      alert("데이터를 가져오는 도중 연결 오류가 생겼습니다. 데모 백업으로 임시 대체합니다.");
      return getLocalBackupRecords();
    }
  } else {
    // 로컬 브라우저 세션 영구 저장소에서 불러오기
    return getLocalBackupRecords();
  }
}

// 로컬 스토리지 배열 복원 helper
function getLocalBackupRecords() {
  const localData = localStorage.getItem("records_data");
  if (!localData) return [];
  try {
    const list = JSON.parse(localData);
    // 날짜 및 작성순 정렬 조합
    return list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  } catch (err) {
    console.error("Local Storage를 추출하던 도중 유효하지 않은 타입 감지:", err);
    return [];
  }
}

// 로컬 일기 임시 배열 덮어쓰기 helper
function saveLocalBackupRecords(records) {
  localStorage.setItem("records_data", JSON.stringify(records));
}

// 이미지 처리 기능 (파일을 업로드하고 URL 반환)
async function processImageUpload(file) {
  if (!file) return "";

  if (isFirebaseActive) {
    try {
      // 이미지 전용 유니크 타임스탬프 기반 파일명 제작
      const fileExtension = file.name.split('.').pop();
      const fileName = `record_img_${Date.now()}_${Math.random().toString(36).substring(2, 7)}.${fileExtension}`;
      const imgStorageRef = ref(storage, `record_images/${fileName}`);
      
      // 파일 업로드 트랜잭션 진행
      const uploadResult = await uploadBytes(imgStorageRef, file);
      // 공개 액세스 가능한 고유 다운로드 주소 취득
      const downloadUrl = await getDownloadURL(uploadResult.ref);
      return downloadUrl;
    } catch (error) {
      console.error("Firebase Storage 업로드 실패:", error);
      throw new Error("클라우드 서버 공간 부족 또는 구성 에러로 이미지 적재가 무산되었습니다.");
    }
  } else {
    // 로컬 데모 모드를 위해 브라우저 Base64 데이터 스트림으로 직렬화해 브라우저에 저장
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = error => reject(error);
      reader.readAsDataURL(file);
    });
  }
}

// 단일 기록 추가 또는 수정 실행기
async function handleSaveRecord(event) {
  event.preventDefault();

  const dateInput = document.getElementById("record-date").value;
  const titleInput = document.getElementById("record-title").value.trim();
  const moodInput = document.getElementById("selected-mood").value;
  const contentInput = document.getElementById("record-content").value.trim();
  const saveBtn = document.getElementById("save-btn");

  if (!dateInput || !titleInput || !moodInput || !contentInput) {
    alert("이름 표시(*)가 되어 있는 입력란은 오늘 하루 다이어리에 모두 담아주셔야 합니다.");
    return;
  }

  // 로딩 상태 피드백 표시
  const originalBtnHtml = saveBtn.innerHTML;
  saveBtn.disabled = true;
  saveBtn.innerHTML = `<span>⏳ 기록을 보관함에 담는 중입니다...</span>`;

  try {
    let finalImageUrl = existingImageUrl;

    // 만약 이미지를 새로 변경하기로 결정했거나 지운 경우
    if (shouldRemoveExistingImage) {
      // Firebase 모드라면 혹시 모를 이전 파일 가용 영역 삭제 처리 가능
      if (isFirebaseActive && existingImageUrl && existingImageUrl.includes("firebasestorage.googleapis.com")) {
        try {
          const prevImgRef = ref(storage, existingImageUrl);
          await deleteObject(prevImgRef);
        } catch (e) {
          console.warn("이전 이미지 비동기 소각 과정 예외 발생 (안전하게 무시):", e);
        }
      }
      finalImageUrl = "";
    }

    // 새 사진 업로드가 발생한 경우
    if (selectedImageFile) {
      finalImageUrl = await processImageUpload(selectedImageFile);
    }

    const nowIso = new Date().toISOString();

    if (currentEditId) {
      // ----------------- [수정 모드] 데이터 업데이트 -----------------
      if (isFirebaseActive) {
        const docRef = doc(db, "records", currentEditId);
        await updateDoc(docRef, {
          date: dateInput,
          title: titleInput,
          mood: moodInput,
          content: contentInput,
          imageUrl: finalImageUrl,
          updatedAt: serverTimestamp()
        });
      } else {
        const list = getLocalBackupRecords();
        const itemIdx = list.findIndex(item => item.id === currentEditId);
        if (itemIdx !== -1) {
          list[itemIdx] = {
            ...list[itemIdx],
            date: dateInput,
            title: titleInput,
            mood: moodInput,
            content: contentInput,
            imageUrl: finalImageUrl,
            updatedAt: nowIso
          };
          saveLocalBackupRecords(list);
        }
      }
      alert("소중하게 작성하셨던 하루 이야기가 수정 업데이트되었습니다. ✨");
    } else {
      // ----------------- [생성 모드] 새 일기 기록 -----------------
      const newId = `id_${Date.now()}`;
      if (isFirebaseActive) {
        await addDoc(collection(db, "records"), {
          date: dateInput,
          title: titleInput,
          mood: moodInput,
          content: contentInput,
          imageUrl: finalImageUrl,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
      } else {
        const list = getLocalBackupRecords();
        const newRecord = {
          id: newId,
          date: dateInput,
          title: titleInput,
          mood: moodInput,
          content: contentInput,
          imageUrl: finalImageUrl,
          createdAt: nowIso,
          updatedAt: nowIso
        };
        list.push(newRecord);
        saveLocalBackupRecords(list);
      }
      alert("당신의 특별했던 영글은 하루가 '기록을 담다'에 안착했습니다. 🍒");
    }

    // 폼 완전 초기화 및 뷰 리플래시
    resetForm();
    await refreshRecordsListView();

  } catch (error) {
    console.error("작업 도중 오류가 유발되었습니다:", error);
    alert(`제출 도중 원인 미상의 결함 발생: ${error.message}`);
  } finally {
    saveBtn.disabled = false;
    saveBtn.innerHTML = originalBtnHtml;
  }
}

// 기록 삭제 비동기 인터페이스 구현함수
async function handleDeleteRecord(id, imageUrl) {
  if (!confirm("지워진 기억은 되돌릴 수 없습니다. 이 하루 일기를 보관함에서 영구 삭제하시겠습니까?")) {
    return;
  }

  try {
    if (isFirebaseActive) {
      // Firestore 문서 삭제 진행
      const docRef = doc(db, "records", id);
      await deleteDoc(docRef);

      // 연이어 Firebase Storage 파일에 유효 주소가 있다면 해당 위치 미디어 정리
      if (imageUrl && imageUrl.includes("firebasestorage.googleapis.com")) {
        try {
          const deleteImgRef = ref(storage, imageUrl);
          await deleteObject(deleteImgRef);
        } catch (storageErr) {
          console.warn("Storage의 백엔드 물리 사진 파일 삭제 실패 또는 타임아웃 지연:", storageErr);
        }
      }
    } else {
      // 로컬 스토리지 필터링 가공
      let list = getLocalBackupRecords();
      list = list.filter(item => item.id !== id);
      saveLocalBackupRecords(list);
    }

    alert("지정된 일기가 안전하게 지워졌습니다. 🍃");
    await refreshRecordsListView();
  } catch (err) {
    console.error("삭제 시도 중 예기치 못한 인터셉트 발생:", err);
    alert(`기록을 지우는 중 실패했습니다: ${err.message}`);
  }
}

// 특정 일기 내용을 수정 영역에 주입하는 어댑터
function handleEditTrigger(id) {
  const targetRecord = allRecords.find(item => item.id === id);
  if (!targetRecord) {
    alert("지정하신 기록 데이터를 내부에서 찾을 수 없습니다.");
    return;
  }

  // 폼 변수 캐시
  currentEditId = id;
  existingImageUrl = targetRecord.imageUrl || "";
  shouldRemoveExistingImage = false;
  selectedImageFile = null;

  // 인풋 주입
  document.getElementById("record-date").value = targetRecord.date;
  document.getElementById("record-title").value = targetRecord.title;
  document.getElementById("record-content").value = targetRecord.content;

  // 기분 주입
  selectMoodChip(targetRecord.mood);

  // 이미지 미리보기 설정
  const previewContainer = document.getElementById("image-preview-container");
  const previewImage = document.getElementById("uploaded-image-preview");
  const uploadInner = document.getElementById("upload-zone-inner");

  if (targetRecord.imageUrl) {
    previewImage.src = targetRecord.imageUrl;
    previewContainer.classList.remove("hidden");
    uploadInner.classList.add("hidden");
  } else {
    previewImage.src = "";
    previewContainer.classList.add("hidden");
    uploadInner.classList.remove("hidden");
  }

  // 수정 상태에 따른 버튼 레이아웃 제어
  document.getElementById("form-heading").textContent = "행복했던 기억 편집하기";
  document.getElementById("save-btn-text").innerHTML = "✏️ 다이어리 수정 완료하기";
  document.getElementById("cancel-edit-button").classList.remove("hidden");

  // 모바일 사용성을 배려하여 에디터 폼 영역으로 부드럽게 스크롤링 포커스
  document.getElementById("diary-form-section").scrollIntoView({
    behavior: "smooth",
    block: "start"
  });
}

/**
 * 4. 렌더링 프레젠테이션 함수군
 */

// 실질 리스트 디스플레이 갱신 핸들러 (검색어와 기분 복합 필터 지원)
async function refreshRecordsListView() {
  const recordsGrid = document.getElementById("records-list-grid");
  const emptyPlaceholder = document.getElementById("empty-state-placeholder");

  // DB 목록 로드
  allRecords = await fetchAllRecords();

  const searchQuery = document.getElementById("search-input").value.toLowerCase().trim();
  const filterMoodValue = document.getElementById("filter-mood").value;

  // 검색어와 기분 활성 상태를 필터 함수로 대입해 한 번에 스크리닝
  const filteredRecords = allRecords.filter(item => {
    // 1) 기분 일치성 체크
    const matchesMood = (filterMoodValue === "all" || item.mood === filterMoodValue);
    
    // 2) 검색어 내용 일치성 체크 (제목 또는 콘텐츠 본문)
    const matchesSearch = !searchQuery || 
                          item.title.toLowerCase().includes(searchQuery) || 
                          item.content.toLowerCase().includes(searchQuery);

    return matchesMood && matchesSearch;
  });

  // UI 공간 구성 제어
  if (filteredRecords.length === 0) {
    recordsGrid.innerHTML = "";
    emptyPlaceholder.classList.remove("hidden");
    return;
  }

  emptyPlaceholder.classList.add("hidden");

  // 동적 HTML 카드 합성
  recordsGrid.innerHTML = filteredRecords.map(item => {
    const meta = moodMeta[item.mood] || { emoji: "📝", className: "calm", desc: "나의 기록" };
    
    // 사진 소스 영역 세팅
    let imageMarkup = "";
    if (item.imageUrl) {
      imageMarkup = `
        <div class="card-image-box">
          <img src="${item.imageUrl}" alt="${item.title}" loading="lazy" referrerpolicy="no-referrer">
        </div>
      `;
    } else {
      // 사진이 생략된 경우 기쁨, 슬픔 등 감정별로 아기자기하게 생성되는 내장 가상 패턴 일러스트로 감성 대체
      imageMarkup = `
        <div class="card-image-box">
          <div class="card-image-placeholder ${meta.className}">
            <span>${meta.emoji}</span>
          </div>
        </div>
      `;
    }

    // 사람이 직관적으로 읽기 쉬운 로컬 연도 날짜 형식 가공
    const formattedDate = new Date(item.date).toLocaleDateString("ko-KR", {
      year: "numeric",
      month: "long",
      day: "numeric",
      weekday: "short"
    });

    // 상세 생성 타임 뱃지 가공
    const updateTime = new Date(item.updatedAt);
    const timeString = `${updateTime.getHours().toString().padStart(2, '0')}:${updateTime.getMinutes().toString().padStart(2, '0')}`;

    return `
      <article class="diary-card" id="card-${item.id}">
        <div class="diary-card-inner">
          
          <!-- 카드 가로 무드 이미지 -->
          ${imageMarkup}

          <!-- 메타라인 표시 -->
          <div class="card-meta">
            <time class="card-date" datetime="${item.date}">${formattedDate}</time>
            <span class="card-badge ${meta.className}">
              <span>${meta.emoji}</span> ${item.mood}
            </span>
          </div>

          <!-- 내용 작성 영역 -->
          <div class="card-body">
            <h3 class="card-title">${escapeHtml(item.title)}</h3>
            <p class="card-text">${escapeHtml(item.content)}</p>
            <div class="card-time-info">📟 기록 보존 시간: ${timeString}</div>
          </div>

          <!-- 하단 관리 버튼바 -->
          <footer class="card-actions">
            <button type="button" class="card-action-btn edit-btn" data-id="${item.id}">
              <span>✏️</span> 수정
            </button>
            <button type="button" class="card-action-btn delete-btn" data-id="${item.id}" data-imageurl="${item.imageUrl || ''}">
              <span>🗑️</span> 삭제
            </button>
          </footer>

        </div>
      </article>
    `;
  }).join("");

  // 이벤트 위임을 이용하지 않고 직관적인 초학용 매핑 처리를 위해 렌더링 후 이벤트 핸들러 개별 리바인딩
  document.querySelectorAll(".edit-btn").forEach(btn => {
    btn.onclick = () => handleEditTrigger(btn.dataset.id);
  });

  document.querySelectorAll(".delete-btn").forEach(btn => {
    btn.onclick = () => handleDeleteRecord(btn.dataset.id, btn.dataset.imageurl);
  });
}

/**
 * 5. 초보자용 편의성을 배려한 뷰/폼 컨트롤 & 헬퍼 함수
 */

// 기분 칩 선택 인터페이스 활성화
function selectMoodChip(moodValue) {
  const chips = document.querySelectorAll(".mood-chip");
  const hiddenInput = document.getElementById("selected-mood");

  chips.forEach(chip => {
    if (chip.dataset.mood === moodValue) {
      chip.classList.add("selected");
    } else {
      chip.classList.remove("selected");
    }
  });

  hiddenInput.value = moodValue;
}

// 에디터 입력 필드 대초기화
function resetForm() {
  currentEditId = null;
  selectedImageFile = null;
  existingImageUrl = "";
  shouldRemoveExistingImage = false;

  // 입력 초기화
  document.getElementById("record-form").reset();
  
  // 날짜 오늘로 기본값 복원
  setDefaultTodayDate();

  // 감정 셀렉터 및 제목 문항 복원
  const chips = document.querySelectorAll(".mood-chip");
  chips.forEach(chip => chip.classList.remove("selected"));
  document.getElementById("selected-mood").value = "";

  // 이미지 미리보기 원복
  document.getElementById("image-preview-container").classList.add("hidden");
  document.getElementById("uploaded-image-preview").src = "";
  document.getElementById("upload-zone-inner").classList.remove("hidden");

  // 버튼 구조 복원
  document.getElementById("form-heading").textContent = "오늘의 기록 담기";
  document.getElementById("save-btn-text").innerHTML = "🌸 다이어리에 마음 담기";
  document.getElementById("cancel-edit-button").classList.add("hidden");
}

// 오늘 날짜로 자동 세팅
function setDefaultTodayDate() {
  const dateField = document.getElementById("record-date");
  const today = new Date();
  const yyyy = today.getFullYear();
  const mm = String(today.getMonth() + 1).padStart(2, '0');
  const dd = String(today.getDate()).padStart(2, '0');
  
  // input[type="date"] 양식은 YYYY-MM-DD 값을 요구합니다.
  dateField.value = `${yyyy}-${mm}-${dd}`;
}

// 악성 검색 및 XSS 주입 대응 텍스트 가디언 이스케이프 헬퍼
function escapeHtml(text) {
  if (!text) return "";
  const map = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#039;'
  };
  return text.replace(/[&<>"']/g, m => map[m]);
}

/**
 * 6. 브라우저 로딩 시 생명주기 이벤트 및 업로드 처리기 바인딩
 */
document.addEventListener("DOMContentLoaded", async () => {
  
  // Firebase 이니셜 테스트
  checkAndInitFirebase();

  // 기본 일자 부여
  setDefaultTodayDate();

  // 감정 선택 칩들 바인딩 이벤트 처리
  const moodChips = document.querySelectorAll(".mood-chip");
  moodChips.forEach(chip => {
    chip.addEventListener("click", () => {
      selectMoodChip(chip.dataset.mood);
    });
  });

  // 검색창 타이핑 리스너 연계
  const searchInput = document.getElementById("search-input");
  const clearSearchBtn = document.getElementById("clear-search-button");

  searchInput.addEventListener("input", () => {
    if (searchInput.value.length > 0) {
      clearSearchBtn.classList.remove("hidden");
    } else {
      clearSearchBtn.classList.add("hidden");
    }
    refreshRecordsListView();
  });

  clearSearchBtn.addEventListener("click", () => {
    searchInput.value = "";
    clearSearchBtn.classList.add("hidden");
    refreshRecordsListView();
    searchInput.focus();
  });

  // 기분 필터 변경 리스너
  document.getElementById("filter-mood").addEventListener("change", () => {
    refreshRecordsListView();
  });

  // 다이어리 데이터 최종 전송 바운더리
  document.getElementById("record-form").addEventListener("submit", handleSaveRecord);

  // 수정 취소 단축 버튼
  document.getElementById("cancel-edit-button").addEventListener("click", (e) => {
    e.preventDefault();
    resetForm();
  });

  // 사진 삭제 인터페이스 연계
  document.getElementById("remove-img-btn").addEventListener("click", (e) => {
    e.stopPropagation(); // 드랍다운 클릭 트리거와 충돌 방지
    selectedImageFile = null;
    shouldRemoveExistingImage = true;
    
    document.getElementById("image-preview-container").classList.add("hidden");
    document.getElementById("uploaded-image-preview").src = "";
    document.getElementById("upload-zone-inner").classList.remove("hidden");
    document.getElementById("record-image").value = ""; // 내부 파일 포인터 클리어
  });

  /**
     * 이미지 업로드 Drag & Drop 및 탐색 행동 제어
     */
  const dropZone = document.getElementById("image-drop-zone");
  const fileInput = document.getElementById("record-image");

  // 드롭존 타격 클릭 시 내부 숨김 파일 엘리먼트 자동 위임 클릭 촉진
  dropZone.addEventListener("click", () => {
    fileInput.click();
  });

  fileInput.addEventListener("change", (e) => {
    if (e.target.files.length > 0) {
      handleFileSelected(e.target.files[0]);
    }
  });

  // 마우스로 파일 이동 시 브라우저 내장 렌더링 차단 (다운로드 무력화)
  ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
    dropZone.addEventListener(eventName, e => e.preventDefault(), false);
    document.body.addEventListener(eventName, e => e.preventDefault(), false);
  });

  // 시각 효과 가중
  ['dragenter', 'dragover'].forEach(eventName => {
    dropZone.addEventListener(eventName, () => {
      dropZone.classList.add('dragover');
    }, false);
  });

  ['dragleave', 'drop'].forEach(eventName => {
    dropZone.addEventListener(eventName, () => {
      dropZone.classList.remove('dragover');
    }, false);
  });

  // 최종 외부 데이터 파일 투하 이벤트 수신
  dropZone.addEventListener("drop", (e) => {
    const dt = e.dataTransfer;
    const files = dt.files;
    if (files.length > 0) {
      handleFileSelected(files[0]);
    }
  });

  // 선택된 파일 사양 가공
  function handleFileSelected(file) {
    if (!file.type.startsWith("image/")) {
      alert("다이어리에는 이미지 형식의 미디어 파일만 수용할 수 있습니다.");
      return;
    }

    // 용량 제한 검증 (5MB)
    if (file.size > 5 * 1024 * 1024) {
      alert("스토리지를 배려하여 사진 한 장의 크기는 최대 5MB로 제한되어 있습니다.");
      return;
    }

    selectedImageFile = file;
    shouldRemoveExistingImage = true; // 사진 교체 예정

    // 첨부 이미지 객체를 브라우저에 임시 시각 로딩
    const reader = new FileReader();
    reader.onload = (e) => {
      document.getElementById("uploaded-image-preview").src = e.target.result;
      document.getElementById("image-preview-container").classList.remove("hidden");
      document.getElementById("upload-zone-inner").classList.add("hidden");
    };
    reader.readAsDataURL(file);
  }

  /**
     * 모달 가이드 핸들러 제어
     */
  const guideModal = document.getElementById("guide-modal-overlay");
  const openGuideBtn = document.getElementById("firebase-guide-btn");
  const closeGuideBtn = document.getElementById("close-guide-btn");

  openGuideBtn.addEventListener("click", () => {
    guideModal.classList.remove("hidden");
  });

  closeGuideBtn.addEventListener("click", () => {
    guideModal.classList.add("hidden");
  });

  // 모달 영역 바깥 배경을 누르면 모달을 자연스럽게 닫아주는 초보자용 배려
  guideModal.addEventListener("click", (e) => {
    if (e.target === guideModal) {
      guideModal.classList.add("hidden");
    }
  });

  // 이스케이프 키 단축 지원
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !guideModal.classList.contains("hidden")) {
      guideModal.classList.add("hidden");
    }
  });

  // 최초 로딩 시 화면에 전체 카드 리스트 인쇄
  await refreshRecordsListView();
});

(async () => {
  /************************************************************
   * TAKİPÇİLERİM HANGİ GÖNDERİLERİ BEĞENMİŞ / BEĞENMEMİŞ?
   *
   * JSON/CSV indirme yok.
   * Sayfa üstüne basit arayüz açar.
   *
   * Kullanım:
   * 1) Instagram'a webden giriş yap
   * 2) Kendi profil sayfana gir
   * 3) F12 > Console
   * 4) Bu kodu yapıştır
   ************************************************************/

  const AYAR = {
    // İlk test için 12 veya 24 iyi.
    // Bütün gönderiler için null yap.
    MAX_POSTS: 24,

    // Çok takipçin varsa test için 100 yapabilirsin.
    // Hepsi için null bırak.
    MAX_FOLLOWERS: null,

    FOLLOWERS_PAGE_SIZE: 100,
    POSTS_PAGE_SIZE: 12,
    REQUEST_DELAY_MS: 900,
  };

  const IG_APP_ID = "936619743392459";

  const state = {
    loading: true,
    status: "Başlatılıyor...",
    error: null,
    me: null,
    posts: [],
    results: [],
    selectedFollowerId: null,
    activeTab: "liked",
    search: "",
    summary: null,
  };

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function getCookie(name) {
    const parts = `; ${document.cookie}`.split(`; ${name}=`);
    if (parts.length !== 2) return null;
    return parts.pop().split(";").shift();
  }

  async function igFetch(url) {
    const res = await fetch(url, {
      method: "GET",
      credentials: "include",
      headers: {
        "x-ig-app-id": IG_APP_ID,
        "x-csrftoken": getCookie("csrftoken") || "",
        "x-requested-with": "XMLHttpRequest",
      },
    });

    if (!res.ok) {
      throw new Error(`Instagram isteği başarısız: HTTP ${res.status}`);
    }

    return await res.json();
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  function setStatus(text) {
    state.status = text;
    renderApp();
    console.log(text);
  }

  function getPostThumb(item) {
    return (
      item?.image_versions2?.candidates?.[0]?.url ||
      item?.carousel_media?.[0]?.image_versions2?.candidates?.[0]?.url ||
      item?.video_versions?.[0]?.url ||
      ""
    );
  }

  async function getUsername() {
    const pathUsername = location.pathname.split("/").filter(Boolean)[0];

    if (
      pathUsername &&
      !["p", "reel", "explore", "accounts", "direct"].includes(pathUsername)
    ) {
      return pathUsername;
    }

    const typed = prompt("Kendi Instagram kullanıcı adını yaz:");
    if (!typed) throw new Error("Kullanıcı adı girilmedi.");
    return typed.replace("@", "").trim();
  }

  async function getProfileByUsername(username) {
    const data = await igFetch(
      `/api/v1/users/web_profile_info/?username=${encodeURIComponent(username)}`
    );

    const user = data?.data?.user;

    if (!user?.id) {
      throw new Error("Profil bilgisi alınamadı. Kendi profil sayfanda olduğundan emin ol.");
    }

    return {
      id: String(user.id),
      username: user.username,
      fullName: user.full_name || "",
      profilePic: user.profile_pic_url_hd || user.profile_pic_url || "",
    };
  }

  async function getFollowers(userId) {
    const followers = [];
    const seen = new Set();
    let maxId = "";

    while (true) {
      const url =
        `/api/v1/friendships/${userId}/followers/` +
        `?count=${AYAR.FOLLOWERS_PAGE_SIZE}` +
        `&search_surface=follow_list_page` +
        (maxId ? `&max_id=${encodeURIComponent(maxId)}` : "");

      const data = await igFetch(url);
      const users = data.users || [];

      for (const u of users) {
        const id = String(u.pk || u.id);
        if (seen.has(id)) continue;

        seen.add(id);

        followers.push({
          id,
          username: u.username || "",
          fullName: u.full_name || "",
          profilePic: u.profile_pic_url || "",
          isPrivate: Boolean(u.is_private),
          isVerified: Boolean(u.is_verified),
        });

        if (AYAR.MAX_FOLLOWERS && followers.length >= AYAR.MAX_FOLLOWERS) {
          return followers;
        }
      }

      setStatus(`Takipçiler alınıyor: ${followers.length}`);

      maxId = data.next_max_id || "";
      if (!maxId) break;

      await sleep(AYAR.REQUEST_DELAY_MS);
    }

    return followers;
  }

  async function getPosts(userId) {
    const posts = [];
    const seen = new Set();
    let maxId = "";

    while (true) {
      const url =
        `/api/v1/feed/user/${userId}/` +
        `?count=${AYAR.POSTS_PAGE_SIZE}` +
        (maxId ? `&max_id=${encodeURIComponent(maxId)}` : "");

      const data = await igFetch(url);
      const items = data.items || [];

      for (const item of items) {
        const mediaId = String(item.pk || item.id?.split("_")?.[0] || item.id);
        if (!mediaId || seen.has(mediaId)) continue;

        seen.add(mediaId);

        const code = item.code || item.shortcode || "";
        const isReel = item.product_type === "clips" || item.media_type === 2;

        posts.push({
          mediaId,
          code,
          url: code
            ? `https://www.instagram.com/${isReel ? "reel" : "p"}/${code}/`
            : "",
          type: isReel ? "Reel / Video" : "Gönderi",
          likeCount: item.like_count ?? "",
          takenAt: item.taken_at
            ? new Date(item.taken_at * 1000).toLocaleString("tr-TR")
            : "",
          caption: item.caption?.text
            ? item.caption.text.replace(/\s+/g, " ").slice(0, 180)
            : "",
          thumb: getPostThumb(item),
        });

        if (AYAR.MAX_POSTS && posts.length >= AYAR.MAX_POSTS) {
          return posts;
        }
      }

      setStatus(`Gönderiler alınıyor: ${posts.length}`);

      maxId = data.next_max_id || "";
      if (!data.more_available || !maxId) break;

      await sleep(AYAR.REQUEST_DELAY_MS);
    }

    return posts;
  }

  async function getPostLikers(mediaId) {
    const data = await igFetch(`/api/v1/media/${mediaId}/likers/`);
    const users = data.users || [];

    return users.map((u) => ({
      id: String(u.pk || u.id),
      username: u.username || "",
      fullName: u.full_name || "",
    }));
  }

  function createUI() {
    document.querySelector("#ig-like-ui-root")?.remove();
    document.querySelector("#ig-like-ui-style")?.remove();

    const style = document.createElement("style");
    style.id = "ig-like-ui-style";
    style.textContent = `
      #ig-like-ui-root {
        position: fixed;
        inset: 0;
        z-index: 999999999;
        background: #0f0f11;
        color: #f5f5f7;
        font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      }

      #ig-like-ui-root * {
        box-sizing: border-box;
      }

      .igla-app {
        height: 100vh;
        display: flex;
        flex-direction: column;
      }

      .igla-header {
        height: 64px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 0 18px;
        border-bottom: 1px solid rgba(255,255,255,0.1);
        background: rgba(20,20,24,0.95);
      }

      .igla-title {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .igla-title strong {
        font-size: 17px;
      }

      .igla-title span {
        font-size: 12px;
        color: #a1a1aa;
      }

      .igla-close {
        border: 0;
        background: #ef4444;
        color: white;
        border-radius: 10px;
        padding: 9px 14px;
        cursor: pointer;
        font-weight: 700;
      }

      .igla-body {
        flex: 1;
        display: grid;
        grid-template-columns: 360px 1fr;
        min-height: 0;
      }

      .igla-sidebar {
        border-right: 1px solid rgba(255,255,255,0.1);
        display: flex;
        flex-direction: column;
        min-height: 0;
        background: #151518;
      }

      .igla-summary {
        padding: 14px;
        border-bottom: 1px solid rgba(255,255,255,0.08);
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px;
      }

      .igla-stat {
        background: rgba(255,255,255,0.055);
        border: 1px solid rgba(255,255,255,0.08);
        border-radius: 12px;
        padding: 10px;
      }

      .igla-stat span {
        display: block;
        color: #a1a1aa;
        font-size: 12px;
        margin-bottom: 3px;
      }

      .igla-stat strong {
        font-size: 19px;
      }

      .igla-search-wrap {
        padding: 12px;
        border-bottom: 1px solid rgba(255,255,255,0.08);
      }

      .igla-search {
        width: 100%;
        padding: 11px 12px;
        border-radius: 10px;
        border: 1px solid rgba(255,255,255,0.12);
        background: #0f0f11;
        color: #fff;
        outline: none;
      }

      .igla-list {
        flex: 1;
        overflow: auto;
        padding: 8px;
      }

      .igla-follower {
        width: 100%;
        display: flex;
        align-items: center;
        gap: 10px;
        background: transparent;
        color: white;
        border: 1px solid transparent;
        border-radius: 12px;
        padding: 9px;
        cursor: pointer;
        text-align: left;
      }

      .igla-follower:hover {
        background: rgba(255,255,255,0.06);
      }

      .igla-follower.active {
        background: rgba(59,130,246,0.2);
        border-color: rgba(59,130,246,0.55);
      }

      .igla-avatar {
        width: 42px;
        height: 42px;
        border-radius: 50%;
        object-fit: cover;
        background: #27272a;
        flex: 0 0 auto;
      }

      .igla-follower-info {
        min-width: 0;
        flex: 1;
      }

      .igla-follower-info strong {
        display: block;
        font-size: 14px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .igla-follower-info span {
        display: block;
        font-size: 12px;
        color: #a1a1aa;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .igla-counts {
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        gap: 3px;
        font-size: 11px;
        color: #d4d4d8;
      }

      .igla-pill {
        border-radius: 999px;
        padding: 3px 7px;
        background: rgba(255,255,255,0.08);
      }

      .igla-pill.good {
        color: #86efac;
      }

      .igla-pill.bad {
        color: #fca5a5;
      }

      .igla-main {
        min-width: 0;
        min-height: 0;
        display: flex;
        flex-direction: column;
      }

      .igla-detail-head {
        padding: 18px;
        border-bottom: 1px solid rgba(255,255,255,0.08);
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
      }

      .igla-selected {
        display: flex;
        align-items: center;
        gap: 12px;
        min-width: 0;
      }

      .igla-selected img {
        width: 54px;
        height: 54px;
        border-radius: 50%;
        object-fit: cover;
        background: #27272a;
      }

      .igla-selected strong {
        display: block;
        font-size: 20px;
      }

      .igla-selected span {
        display: block;
        color: #a1a1aa;
        font-size: 13px;
      }

      .igla-tabs {
        display: flex;
        gap: 8px;
      }

      .igla-tab {
        border: 1px solid rgba(255,255,255,0.12);
        background: rgba(255,255,255,0.05);
        color: white;
        border-radius: 999px;
        padding: 10px 14px;
        cursor: pointer;
        font-weight: 700;
      }

      .igla-tab.active {
        background: #2563eb;
        border-color: #60a5fa;
      }

      .igla-posts {
        flex: 1;
        overflow: auto;
        padding: 16px;
      }

      .igla-post-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
        gap: 12px;
      }

      .igla-post-card {
        border: 1px solid rgba(255,255,255,0.1);
        background: rgba(255,255,255,0.045);
        border-radius: 14px;
        overflow: hidden;
      }

      .igla-thumb {
        width: 100%;
        height: 170px;
        object-fit: cover;
        background: #27272a;
        display: block;
      }

      .igla-post-content {
        padding: 12px;
      }

      .igla-post-content strong {
        display: block;
        margin-bottom: 5px;
      }

      .igla-post-content p {
        margin: 8px 0;
        color: #d4d4d8;
        font-size: 13px;
        line-height: 1.35;
      }

      .igla-post-meta {
        color: #a1a1aa;
        font-size: 12px;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .igla-open {
        display: inline-block;
        margin-top: 10px;
        color: white;
        background: #2563eb;
        text-decoration: none;
        border-radius: 9px;
        padding: 8px 10px;
        font-weight: 700;
        font-size: 13px;
      }

      .igla-empty,
      .igla-loading {
        height: 100%;
        display: flex;
        align-items: center;
        justify-content: center;
        color: #a1a1aa;
        text-align: center;
        padding: 30px;
      }

      .igla-error {
        color: #fecaca;
        background: rgba(239,68,68,0.15);
        border: 1px solid rgba(239,68,68,0.4);
        padding: 16px;
        border-radius: 14px;
        max-width: 700px;
      }

      @media (max-width: 850px) {
        .igla-body {
          grid-template-columns: 1fr;
        }

        .igla-sidebar {
          max-height: 42vh;
          border-right: 0;
          border-bottom: 1px solid rgba(255,255,255,0.1);
        }

        .igla-detail-head {
          align-items: flex-start;
          flex-direction: column;
        }
      }
    `;

    const root = document.createElement("div");
    root.id = "ig-like-ui-root";

    document.head.appendChild(style);
    document.body.appendChild(root);

    renderApp();
  }

  function getFilteredResults() {
    const q = state.search.trim().toLowerCase();

    if (!q) return state.results;

    return state.results.filter((r) => {
      return (
        r.username.toLowerCase().includes(q) ||
        r.fullName.toLowerCase().includes(q)
      );
    });
  }

  function getSelectedFollower() {
    return state.results.find((r) => r.id === state.selectedFollowerId) || null;
  }

  function renderApp() {
    const root = document.querySelector("#ig-like-ui-root");
    if (!root) return;

    if (state.error) {
      root.innerHTML = `
        <div class="igla-app">
          <div class="igla-header">
            <div class="igla-title">
              <strong>Takipçi Beğeni Analizi</strong>
              <span>Hata oluştu</span>
            </div>
            <button class="igla-close" id="igla-close">Kapat</button>
          </div>
          <div class="igla-loading">
            <div class="igla-error">
              <strong>Hata:</strong><br><br>
              ${escapeHtml(state.error)}
            </div>
          </div>
        </div>
      `;

      document.querySelector("#igla-close")?.addEventListener("click", closeUI);
      return;
    }

    if (state.loading) {
      root.innerHTML = `
        <div class="igla-app">
          <div class="igla-header">
            <div class="igla-title">
              <strong>Takipçi Beğeni Analizi</strong>
              <span>Instagram verileri taranıyor</span>
            </div>
            <button class="igla-close" id="igla-close">Kapat</button>
          </div>
          <div class="igla-loading">
            <div>
              <h2>Tarama devam ediyor...</h2>
              <p>${escapeHtml(state.status)}</p>
              <p style="font-size:12px;color:#71717a">
                Bu işlem takipçi ve gönderi sayısına göre biraz sürebilir.
              </p>
            </div>
          </div>
        </div>
      `;

      document.querySelector("#igla-close")?.addEventListener("click", closeUI);
      return;
    }

    const filtered = getFilteredResults();
    const selected = getSelectedFollower();

    const summaryHtml = `
      <div class="igla-summary">
        <div class="igla-stat">
          <span>Takipçi</span>
          <strong>${state.summary.scannedFollowerCount}</strong>
        </div>
        <div class="igla-stat">
          <span>Gönderi</span>
          <strong>${state.summary.scannedPostCount}</strong>
        </div>
        <div class="igla-stat">
          <span>Toplam beğendi</span>
          <strong>${state.summary.totalLikedByFollowers}</strong>
        </div>
        <div class="igla-stat">
          <span>Toplam beğenmedi</span>
          <strong>${state.summary.totalNotLikedByFollowers}</strong>
        </div>
      </div>
    `;

    const followersHtml = filtered
      .map((r) => {
        const active = r.id === state.selectedFollowerId ? "active" : "";
        const avatar = r.profilePic
          ? `<img class="igla-avatar" src="${escapeHtml(r.profilePic)}">`
          : `<div class="igla-avatar"></div>`;

        return `
          <button class="igla-follower ${active}" data-follower-id="${escapeHtml(r.id)}">
            ${avatar}
            <div class="igla-follower-info">
              <strong>@${escapeHtml(r.username)}</strong>
              <span>${escapeHtml(r.fullName || "İsim yok")}</span>
            </div>
            <div class="igla-counts">
              <span class="igla-pill good">✓ ${r.likedCount}</span>
              <span class="igla-pill bad">✕ ${r.notLikedCount}</span>
            </div>
          </button>
        `;
      })
      .join("");

    const detailHtml = selected ? renderDetail(selected) : `
      <div class="igla-empty">
        <div>
          <h2>Takipçi seç</h2>
          <p>Sol listeden bir takipçiye tıkladığında gönderi listesi burada görünecek.</p>
        </div>
      </div>
    `;

    root.innerHTML = `
      <div class="igla-app">
        <div class="igla-header">
          <div class="igla-title">
            <strong>Takipçi Beğeni Analizi</strong>
            <span>@${escapeHtml(state.me.username)} hesabı için oluşturuldu</span>
          </div>
          <button class="igla-close" id="igla-close">Kapat</button>
        </div>

        <div class="igla-body">
          <aside class="igla-sidebar">
            ${summaryHtml}

            <div class="igla-search-wrap">
              <input
                id="igla-search"
                class="igla-search"
                placeholder="Takipçi ara..."
                value="${escapeHtml(state.search)}"
              >
            </div>

            <div class="igla-list">
              ${followersHtml || `<div class="igla-empty">Sonuç bulunamadı.</div>`}
            </div>
          </aside>

          <main class="igla-main">
            ${detailHtml}
          </main>
        </div>
      </div>
    `;

    bindEvents();
  }

  function renderDetail(selected) {
    const posts = state.activeTab === "liked" ? selected.likedPosts : selected.notLikedPosts;

    const title =
      state.activeTab === "liked"
        ? `Beğendiği gönderiler: ${selected.likedCount}`
        : `Beğenmediği gönderiler: ${selected.notLikedCount}`;

    const avatar = selected.profilePic
      ? `<img src="${escapeHtml(selected.profilePic)}">`
      : `<div class="igla-avatar"></div>`;

    const postCards = posts
      .map((p) => {
        const thumb = p.thumb
          ? `<img class="igla-thumb" src="${escapeHtml(p.thumb)}">`
          : `<div class="igla-thumb"></div>`;

        return `
          <div class="igla-post-card">
            ${thumb}
            <div class="igla-post-content">
              <strong>${escapeHtml(p.type)}</strong>

              <div class="igla-post-meta">
                <span>${escapeHtml(p.takenAt || "Tarih yok")}</span>
                <span>Media ID: ${escapeHtml(p.mediaId)}</span>
              </div>

              ${
                p.caption
                  ? `<p>${escapeHtml(p.caption)}</p>`
                  : `<p style="color:#71717a">Açıklama yok.</p>`
              }

              ${
                p.url
                  ? `<a class="igla-open" href="${escapeHtml(p.url)}" target="_blank">Gönderiyi aç</a>`
                  : ""
              }
            </div>
          </div>
        `;
      })
      .join("");

    return `
      <div class="igla-detail-head">
        <div class="igla-selected">
          ${avatar}
          <div>
            <strong>@${escapeHtml(selected.username)}</strong>
            <span>${escapeHtml(selected.fullName || "İsim yok")}</span>
            <span>${escapeHtml(title)}</span>
          </div>
        </div>

        <div class="igla-tabs">
          <button class="igla-tab ${state.activeTab === "liked" ? "active" : ""}" data-tab="liked">
            Beğendiği
          </button>
          <button class="igla-tab ${state.activeTab === "notLiked" ? "active" : ""}" data-tab="notLiked">
            Beğenmediği
          </button>
        </div>
      </div>

      <div class="igla-posts">
        ${
          posts.length
            ? `<div class="igla-post-grid">${postCards}</div>`
            : `<div class="igla-empty">Bu sekmede gösterilecek gönderi yok.</div>`
        }
      </div>
    `;
  }

  function bindEvents() {
    document.querySelector("#igla-close")?.addEventListener("click", closeUI);

    document.querySelector("#igla-search")?.addEventListener("input", (e) => {
      state.search = e.target.value;
      renderApp();
    });

    document.querySelectorAll(".igla-follower").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.selectedFollowerId = btn.dataset.followerId;
        renderApp();
      });
    });

    document.querySelectorAll(".igla-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activeTab = btn.dataset.tab;
        renderApp();
      });
    });
  }

  function closeUI() {
    document.querySelector("#ig-like-ui-root")?.remove();
    document.querySelector("#ig-like-ui-style")?.remove();
  }

  async function runScan() {
    try {
      createUI();

      const username = await getUsername();

      setStatus("Profil bilgisi alınıyor...");
      state.me = await getProfileByUsername(username);

      setStatus("Takipçiler alınıyor...");
      const followers = await getFollowers(state.me.id);

      setStatus("Gönderiler alınıyor...");
      const posts = await getPosts(state.me.id);
      state.posts = posts;

      if (!followers.length) {
        throw new Error("Takipçi bulunamadı veya takipçi listesi alınamadı.");
      }

      if (!posts.length) {
        throw new Error("Gönderi bulunamadı veya gönderiler alınamadı.");
      }

      const resultMap = new Map();

      for (const follower of followers) {
        resultMap.set(follower.id, {
          ...follower,
          likedCount: 0,
          notLikedCount: 0,
          likedPosts: [],
          notLikedPosts: [],
        });
      }

      for (let i = 0; i < posts.length; i++) {
        const post = posts[i];

        setStatus(
          `Beğenenler alınıyor: ${i + 1}/${posts.length} gönderi`
        );

        const likers = await getPostLikers(post.mediaId);
        const likerIds = new Set(likers.map((u) => u.id));

        for (const follower of followers) {
          const row = resultMap.get(follower.id);

          const miniPost = {
            mediaId: post.mediaId,
            code: post.code,
            url: post.url,
            type: post.type,
            takenAt: post.takenAt,
            caption: post.caption,
            thumb: post.thumb,
          };

          if (likerIds.has(follower.id)) {
            row.likedCount += 1;
            row.likedPosts.push(miniPost);
          } else {
            row.notLikedCount += 1;
            row.notLikedPosts.push(miniPost);
          }
        }

        await sleep(AYAR.REQUEST_DELAY_MS);
      }

      const results = [...resultMap.values()].sort((a, b) => {
        if (b.notLikedCount !== a.notLikedCount) {
          return b.notLikedCount - a.notLikedCount;
        }
        return a.username.localeCompare(b.username);
      });

      state.results = results;
      state.selectedFollowerId = results[0]?.id || null;

      state.summary = {
        scannedFollowerCount: followers.length,
        scannedPostCount: posts.length,
        totalLikedByFollowers: results.reduce((sum, r) => sum + r.likedCount, 0),
        totalNotLikedByFollowers: results.reduce((sum, r) => sum + r.notLikedCount, 0),
      };

      state.loading = false;
      state.status = "Bitti.";
      renderApp();

      console.log("Bitti. Arayüz hazır.");
      console.table(
        results.map((r) => ({
          username: r.username,
          liked: r.likedCount,
          notLiked: r.notLikedCount,
        }))
      );
    } catch (err) {
      state.loading = false;
      state.error = err.message || String(err);
      renderApp();
      console.error(err);
    }
  }

  runScan();
})();
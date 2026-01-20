/***********************
       *  Firebase imports
       ***********************/
      import { initializeApp } from "https://www.gstatic.com/firebasejs/12.8.0/firebase-app.js";
      import {
        getFirestore,
        collection,
        addDoc,
        doc,
        setDoc,
        updateDoc,
        deleteDoc,
        onSnapshot,
        serverTimestamp,
        query,
        orderBy
      } from "https://www.gstatic.com/firebasejs/12.8.0/firebase-firestore.js";
      import {
        getAuth,
        signInAnonymously,
        onAuthStateChanged
      } from "https://www.gstatic.com/firebasejs/12.8.0/firebase-auth.js";

      // Firebase JS SDK is actively versioned; we're pinning a known recent version for stability. :contentReference[oaicite:6]{index=6}

      /***********************
       *  1) PASTE YOUR CONFIG
       ***********************/
      const firebaseConfig = {
       apiKey: "AIzaSyApmJs40Wn_-Xp9UEIYPTCyvcBtm2ErIEo",
  authDomain: "norwich-coffee.firebaseapp.com",
  projectId: "norwich-coffee",
  storageBucket: "norwich-coffee.firebasestorage.app",
  messagingSenderId: "579211470683",
  appId: "1:579211470683:web:9ef23b76cd14b8b4c05c7e"
      };

      /***********************
       *  App state
       ***********************/
      const VIBES = ["writing","creative","social","cosy","quiet","busy","inspiring","aesthetic"];
      let selectedVibes = new Set();
      let allPlaces = []; // raw from firestore
      let filteredPlaces = []; // after filters
      let activeVibeFilter = ""; // quick filter single vibe
      let uid = null;

      const flow = {
        budget: "any",        // any | affordable | highend
        atmo: "any",          // any | quiet | busy
        intent: "",           // one of VIBES, optional
        silly: "any",         // any | yes | no
        onlyReturn: "any",    // any | yes | no
        quality: "balanced"   // balanced | prioritise | ignore
      };

      /***********************
       *  DOM helpers
       ***********************/
      const $ = (placeId) => document.getElementById(placeId);
      const esc = (s) => (s ?? "").toString().replace(/[&<>"']/g, (c) => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;" }[c]));

      function money(n){
        if (n === null || n === undefined || n === "") return "";
        const num = Number(n);
        if (Number.isNaN(num)) return "";
        return "£" + num.toFixed(2);
      }

      function parseMoney(val){
        if (!val) return null;
        const cleaned = String(val).replace(/[^0-9.]/g, "");
        if (!cleaned) return null;
        const num = Number(cleaned);
        return Number.isFinite(num) ? num : null;
      }

      function setStatus(text, tone="neutral"){
        const pill = $("statusPill");
        pill.textContent = text;
        pill.className = "rounded-full px-3 py-1 text-xs";
        if (tone === "ok") pill.classList.add("bg-emerald-50","text-emerald-700","border","border-emerald-200");
        else if (tone === "bad") pill.classList.add("bg-rose-50","text-rose-700","border","border-rose-200");
        else pill.classList.add("bg-slate-100","text-slate-700");
      }

      function showPage(page) {
        const places = document.getElementById("pagePlaces");
        const vibes = document.getElementById("pageVibes");

        if (!places || !vibes) return;

        if (page === "vibes") {
          places.classList.add("hidden");
          vibes.classList.remove("hidden");
        } else {
          vibes.classList.add("hidden");
          places.classList.remove("hidden");
        }
      }

      function handleRoute() {
        const hash = (location.hash || "#places").replace("#", "");
        showPage(hash);
      }

      window.addEventListener("hashchange", handleRoute);
      handleRoute(); // run on first load

      function placeIcon(type){
  const map = {
    cafe: "☕",
    "coffee shop": "🫘",
    "farm shop": "🌾",
    pub: "🍺",
    bar: "🍸",
    restaurant: "🍽️",
    truck: "🚚"
  };
  return map[type] || "☕";
}

let activeDetailsPlace = null;

function openDetails(place){
  activeDetailsPlace = place;

  const modal = $("detailsModal");
  modal.dataset.placeId = place.placeId;

  modal.classList.remove("hidden");
  modal.classList.add("flex");

  $("detailsTitle").textContent = place.place ?? "—";
  $("detailsSubtitle").textContent = place.location ?? "";

  $("detailsTile").textContent = placeIcon(place.type);


$("detailsPrice").textContent =
  place.priceFlatWhite != null ? money(place.priceFlatWhite) : "—";

$("detailsAltMilk").textContent =
  place.priceAltMilk != null ? money(place.priceAltMilk) : "—";

$("detailsSyrup").textContent =
  place.priceSyrup != null ? money(place.priceSyrup) : "—";

$("detailsRating").textContent =
  place.flatWhiteRating ? `★ ${place.flatWhiteRating}/5` : "—";

  $("detailsNotes").textContent = place.flatWhiteNotes?.trim() ? place.flatWhiteNotes : "—";
  $("detailsWhy").textContent = place.whyHere?.trim() ? place.whyHere : "—";

  const vibesWrap = $("detailsVibes");
  vibesWrap.innerHTML = "";
  (place.vibeTags ?? []).forEach(v => {
    const chip = document.createElement("span");
    chip.className = "rounded-full bg-[var(--orange-100)] px-3 py-1 text-xs ring-1 ring-[var(--orange-200)]";
    chip.textContent = v;
    vibesWrap.appendChild(chip);
  });

  $("detailsDeleteBtn").classList.add("hidden"); // keep hidden for now
}

function closeDetails(){
  const modal = $("detailsModal");
  modal.classList.add("hidden");
  modal.classList.remove("flex");
  activeDetailsPlace = null;
}

      /***********************
       *  Modal
       ***********************/
      function openModal(mode="add", place=null){
        $("modal").classList.remove("hidden");
        $("placeForm").reset();
        selectedVibes = new Set();

        $("docId").value = place?.id ?? "";
        $("modalTitle").textContent = mode === "edit" ? "Edit place" : "Add place";
        $("deleteBtn").classList.toggle("hidden", mode !== "edit");

        // populate vibe picker + chosen
        renderVibePicker();
        renderChosenVibes();

        if (place){
          $("place").value = place.place ?? "";
          $("location").value = place.location ?? "";
          $("type").value = place.type ?? "";
          $("flatWhiteRating").value = place.flatWhiteRating ?? "";
          $("flatWhiteNotes").value = place.flatWhiteNotes ?? "";
          $("priceFlatWhite").value = place.priceFlatWhite ?? "";
          $("priceAltMilk").value = place.priceAltMilk ?? "";
          $("priceSyrup").value = place.priceSyrup ?? "";
          $("sillyDrinks").checked = !!place.sillyDrinks;
          $("whyHere").value = place.whyHere ?? "";
          $("wouldReturn").value = (place.wouldReturn === true) ? "true" : (place.wouldReturn === false ? "false" : "");

          (place.vibeTags ?? []).forEach(v => selectedVibes.add(v));
          renderChosenVibes();
        }
      }

      function closeModal(){
        $("modal").classList.add("hidden");
      }

      document.getElementById("addBtn").addEventListener("click", () => {
        location.hash = "#places";
        openModal("add");
      });

      /***********************
       *  Vibe picker
       ***********************/
      function renderVibePicker(){
        const wrap = $("vibePicker");
        wrap.innerHTML = "";
        VIBES.forEach(v => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "rounded-2xl border border-transparent px-3 py-2 text-sm hover:bg-slate-50";
          btn.textContent = v;
          btn.addEventListener("click", () => {
            if (selectedVibes.has(v)) selectedVibes.delete(v);
            else selectedVibes.add(v);
            renderChosenVibes();
          });
          wrap.appendChild(btn);
        });
      }

      function renderChosenVibes(){
        const wrap = $("vibeChosen");
        wrap.innerHTML = "";
        if (selectedVibes.size === 0){
          wrap.innerHTML = `<p class="text-xs text-slate-500">No vibe tags selected.</p>`;
          return;
        }
        [...selectedVibes].sort().forEach(v => {
          const chip = document.createElement("span");
          chip.className = "chip bg-white";
          chip.innerHTML = `<span>${esc(v)}</span>
            <button type="button" aria-label="remove">×</button>`;
          chip.querySelector("button").addEventListener("click", () => {
            selectedVibes.delete(v);
            renderChosenVibes();
          });
          wrap.appendChild(chip);
        });
      }

      /***********************
       *  List rendering
       ***********************/
      function placeCard(p){
  const vibes = (p.vibeTags ?? []).slice(0, 3);
  const rating = p.flatWhiteRating ? `★ ${p.flatWhiteRating}/5` : "";
  const price = (p.priceFlatWhite != null) ? money(p.priceFlatWhite) : "";
  const icon = placeIcon(p.type);
const tile = `
  <div class="relative h-28 w-full rounded-2xl
              bg-gradient-to-br from-[var(--orange-100)] to-white
              ring-1 ring-slate-200/60">
    <span class="absolute inset-0 flex items-center justify-center text-4xl">
      ${icon}
    </span>
    ${p.type ? `
      <span class="absolute bottom-2 right-2 rounded-full bg-white/80 px-2 py-0.5 text-xs font-medium">
        ${esc(p.type)}
      </span>
    ` : ""}
  </div>
`;

  return `
    <button class="group w-full text-left rounded-3xl bg-white/70 p-4 shadow-sm ring-1 ring-slate-200/60
                   transition hover:shadow-md hover:-translate-y-0.5"
            data-id="${esc(p.placeId)}">
            
${tile}

    <div class="mt-3 flex items-start justify-between gap-3">
      <div class="min-w-0">
        <h3 class="truncate text-base font-semibold">${esc(p.place ?? "")}</h3>
        <p class="truncate text-sm text-slate-600">${esc(p.location ?? "")}</p>
      </div>

      <div class="text-right">
        ${price ? `<p class="text-sm font-semibold">${esc(price)}</p>` : ""}
        ${rating ? `<p class="text-xs text-slate-500">${esc(rating)}</p>` : ""}
      </div>
    </div>

    <div class="mt-3 flex flex-wrap gap-2">
        ${p.type ? `<span class="rounded-full bg-white px-3 py-1 text-xs ring-1 ring-slate-200/60">${esc(p.type)}</span>` : ""}
        ${vibes.map(v => `<span class="rounded-full bg-[var(--orange-100)] px-3 py-1 text-xs ring-1 ring-[var(--orange-200)]">${esc(v)}</span>`).join("")}
      </div>

      ${p.flatWhiteNotes ? `<p class="mt-3 line-clamp-2 text-sm text-slate-700">${esc(p.flatWhiteNotes)}</p>` : ""}
    </button>
  `;
}

      function renderPlaces(){
        const wrap = $("placesList");
        wrap.innerHTML = filteredPlaces.length
          ? filteredPlaces.map(placeCard).join("")
          : `<div class="p-6 text-sm text-slate-600">No matches. Try clearing filters or adding more places.</div>`;

        $("countP").textContent = `${filteredPlaces.length} place${filteredPlaces.length === 1 ? "" : "s"}`;

        wrap.querySelectorAll("button[data-id]").forEach(btn => {
          btn.addEventListener("click", () => {
            const placeId = btn.getAttribute("data-id");
            const selectedPlace = allPlaces.find(x => x.placeId === placeId);
            if (selectedPlace) openDetails(selectedPlace);
          });
        });
      }

      /***********************
       *  Filters
       ***********************/
      function applyFilters(){
        const q = $("searchBox").value.trim().toLowerCase();
        const type = $("typeFilter").value;
        const rf = $("returnFilter").value;

        filteredPlaces = allPlaces.filter(p => {
          // search
          if (q){
            const blob = [
              p.place, p.location, p.type, p.flatWhiteNotes, p.whyHere,
              (p.vibeTags ?? []).join(" ")
            ].join(" ").toLowerCase();
            if (!blob.includes(q)) return false;
          }

          // type
          if (type && (p.type ?? "") !== type) return false;

          // return
          if (rf){
            const want = (rf === "true");
            if (p.wouldReturn !== want) return false;
          }

          // vibe filter (single vibe)
          if (activeVibeFilter){
            const tags = p.vibeTags ?? [];
            if (!tags.includes(activeVibeFilter)) return false;
          }

          return true;
        });

        // mild default sort: best flat white first, then name
        filteredPlaces.sort((a,b) => {
          const ar = Number(a.flatWhiteRating ?? 0);
          const br = Number(b.flatWhiteRating ?? 0);
          if (br !== ar) return br - ar;
          return String(a.place ?? "").localeCompare(String(b.place ?? ""));
        });

        renderPlaces();
      }

      function toggleVibeFilter(v){
        activeVibeFilter = (activeVibeFilter === v) ? "" : v;
        // visual state
        document.querySelectorAll(".vibeFilterBtn").forEach(b => {
          const on = b.getAttribute("data-vibe") === activeVibeFilter;
          b.classList.toggle("bg-slate-900", on);
          b.classList.toggle("text-white", on);
          b.classList.toggle("border-slate-900", on);
        });
        applyFilters();
      }

      /***********************
       *  Suggestion scoring
       ***********************/
      function scorePlace(p){
        let score = 0;

        const tags = new Set(p.vibeTags ?? []);
        const price = (p.priceFlatWhite ?? null);
        const rating = Number(p.flatWhiteRating ?? 0);

        // vibe intent
        if (flow.intent){
          if (tags.has(flow.intent)) score += 25;
          else score -= 5;
        }

        // atmosphere
        if (flow.atmo !== "any"){
          if (tags.has(flow.atmo)) score += 15;
          else score -= 4;
        }

        // silly drinks
        if (flow.silly === "yes"){
          score += p.sillyDrinks ? 8 : -2;
        } else if (flow.silly === "no"){
          score += p.sillyDrinks ? -3 : 4;
        }

        // return
        if (flow.onlyReturn === "yes"){
          score += (p.wouldReturn === true) ? 12 : -20;
        }

        // budget (heuristic)
        // affordable: under ~£3.40 gets a boost; high-end: over ~£3.80 gets a boost
        // if missing price, neutral.
        if (price != null){
          if (flow.budget === "affordable"){
            score += (price <= 3.40) ? 14 : (price <= 3.80 ? 4 : -6);
          } else if (flow.budget === "highend"){
            score += (price >= 3.80) ? 12 : (price >= 3.40 ? 3 : -5);
          }
        }

        // flat white quality preference
        if (flow.quality === "prioritise"){
          score += rating * 6; // up to +30
        } else if (flow.quality === "balanced"){
          score += rating * 3; // up to +15
        } else {
          // ignore
        }

        // slight boost if has notes (more confident data)
        if (p.flatWhiteNotes) score += 2;

        return score;
      }

      function renderSuggestions(){
        const box = $("suggestions");
        if (!allPlaces.length){
          box.innerHTML = `<p class="text-sm text-slate-600">Add some places first.</p>`;
          return;
        }

        const ranked = [...allPlaces]
          .map(p => ({ p, score: scorePlace(p) }))
          .sort((a,b) => b.score - a.score)
          .slice(0, 6);

        box.innerHTML = ranked.map(({p,score}) => {
          const chips = (p.vibeTags ?? []).slice(0, 4).map(v => `<span class="chip bg-white">${esc(v)}</span>`).join("");
          return `
            <div class="rounded-2xl border border-transparent bg-white p-3">
              <div class="flex items-start justify-between gap-3">
                <div>
                  <p class="font-semibold">${esc(p.place ?? "")}</p>
                  <p class="text-sm text-slate-600">${esc(p.location ?? "")}</p>
                </div>
                <div class="text-right">
                  <p class="mono text-sm font-semibold">${Math.round(score)}</p>
                  <p class="text-xs text-slate-500">${p.priceFlatWhite != null ? money(p.priceFlatWhite) : ""}</p>
                </div>
              </div>
              <div class="mt-2 flex flex-wrap gap-2">${chips}</div>
              <div class="mt-2 flex gap-2">
                <button class="openFromSuggest rounded-2xl border border-transparent px-3 py-2 text-sm hover:bg-slate-50" data-id="${esc(p.placeId)}">
                  Open
                </button>
              </div>
            </div>
          `;
        }).join("");

        box.querySelectorAll(".openFromSuggest").forEach(btn => {
          btn.addEventListener("click", () => {
            const placeId = btn.getAttribute("data-id");
            const selectedPlace = allPlaces.find(x => x.placeId === placeId);
            if (selectedPlace) openModal("edit", selectedPlace);
          });
        });
      }

      function resetFlow(){
        flow.budget = "any";
        flow.atmo = "any";
        flow.intent = "";
        flow.silly = "any";
        flow.onlyReturn = "any";
        flow.quality = "balanced";
        $("flowSilly").value = "any";
        $("flowReturn").value = "any";
        $("flowQuality").value = "balanced";
        // clear visual state of flow buttons
        document.querySelectorAll(".flowBtn").forEach(b => {
          b.classList.remove("bg-slate-900","text-white","border-slate-900");
        });
        $("suggestions").innerHTML = "";
      }

      function setFlowButtonState(groupAttr, value){
        // groupAttr = data-flow-budget / data-flow-atmo / data-flow-intent
        document.querySelectorAll(`button[${groupAttr}]`).forEach(b => {
          const on = b.getAttribute(groupAttr) === value;
          b.classList.toggle("bg-slate-900", on);
          b.classList.toggle("text-white", on);
          b.classList.toggle("border-slate-900", on);
        });
      }

      /***********************
       *  Firebase init + realtime sync
       ***********************/
      const app = initializeApp(firebaseConfig);
      const db = getFirestore(app);
      const auth = getAuth(app);

      setStatus("Connecting…");

      onAuthStateChanged(auth, async (user) => {
        if (!user){
          try {
            await signInAnonymously(auth);
          } catch (e){
            console.error(e);
            setStatus("Auth failed", "bad");
            return;
          }
          return;
        }

        uid = user.uid;
        $("uidP").textContent = uid;
        setStatus("Online", "ok");

        // realtime list
        const q = query(collection(db, "places"), orderBy("updatedAt", "desc"));
        onSnapshot(q, (snap) => {
          allPlaces = snap.docs.map(d => ({ placeId: d.id, ...d.data() }));
          applyFilters();
        }, (err) => {
          console.error(err);
          setStatus("Firestore error", "bad");
        });
      });

      /***********************
       *  Events
       ***********************/
      $("closeModalBtn").addEventListener("click", closeModal);
      $("cancelBtn").addEventListener("click", closeModal);
      $("modal").addEventListener("click", (e) => {
        if (e.target === $("modal")) closeModal();
      });

      $("placeForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        if (!uid){
          alert("Not signed in yet. Try again in a second.");
          return;
        }

        const placeId = $("docId").value.trim();
        const data = {
          place: $("place").value.trim(),
          location: $("location").value.trim(),
          type: $("type").value,
          flatWhiteRating: $("flatWhiteRating").value ? Number($("flatWhiteRating").value) : null,
          flatWhiteNotes: $("flatWhiteNotes").value.trim(),
          priceFlatWhite: parseMoney($("priceFlatWhite").value),
          priceAltMilk: parseMoney($("priceAltMilk").value),
          priceSyrup: parseMoney($("priceSyrup").value),
          sillyDrinks: $("sillyDrinks").checked,
          vibeTags: [...selectedVibes],
          whyHere: $("whyHere").value.trim(),
          wouldReturn: $("wouldReturn").value === "" ? null : ($("wouldReturn").value === "true"),
          updatedAt: serverTimestamp(),
          updatedBy: uid
        };

        try {
          if (placeId){
            await updateDoc(doc(db, "places", placeId), data);
          } else {
            await addDoc(collection(db, "places"), {
              ...data,
              createdAt: serverTimestamp(),
              createdBy: uid
            });
          }
          closeModal();
        } catch (err){
          console.error(err);
          alert("Save failed. Check Firestore rules and your config.");
        }
      });

      $("deleteBtn").addEventListener("click", async () => {
        const placeId = $("docId").value.trim();
        if (!placeId) return;
        if (!confirm("Delete this place?")) return;
        try {
          await deleteDoc(doc(db, "places", placeId));
          closeModal();
        } catch (err){
          console.error(err);
          alert("Delete failed.");
        }
      });

      $("closeDetailsBtn").addEventListener("click", closeDetails);

$("detailsModal").addEventListener("click", (e) => {
  if (e.target.classList.contains("modal-backdrop")) closeDetails();
});

$("detailsEditBtn").addEventListener("click", () => {
  const placeId = $("detailsModal").dataset.placeId;
  const selectedPlace = allPlaces.find(x => x.placeId === placeId);
  if (!selectedPlace) return;

  closeDetails();
  openModal('edit', selectedPlace);
});

      // Filters
      $("searchBox").addEventListener("input", applyFilters);
      $("typeFilter").addEventListener("change", applyFilters);
      $("returnFilter").addEventListener("change", applyFilters);

      document.querySelectorAll(".vibeFilterBtn").forEach(btn => {
        btn.addEventListener("click", () => toggleVibeFilter(btn.getAttribute("data-vibe")));
      });

      $("clearFiltersBtn").addEventListener("click", () => {
        $("searchBox").value = "";
        $("typeFilter").value = "";
        $("returnFilter").value = "";
        activeVibeFilter = "";
        document.querySelectorAll(".vibeFilterBtn").forEach(b => {
          b.classList.remove("bg-slate-900","text-white","border-slate-900");
        });
        applyFilters();
      });

      // Flow buttons
      document.querySelectorAll("button[data-flow-budget]").forEach(btn => {
        btn.addEventListener("click", () => {
          flow.budget = btn.getAttribute("data-flow-budget");
          setFlowButtonState("data-flow-budget", flow.budget);
        });
      });

      document.querySelectorAll("button[data-flow-atmo]").forEach(btn => {
        btn.addEventListener("click", () => {
          flow.atmo = btn.getAttribute("data-flow-atmo");
          setFlowButtonState("data-flow-atmo", flow.atmo);
        });
      });

      document.querySelectorAll("button[data-flow-intent]").forEach(btn => {
        btn.addEventListener("click", () => {
          flow.intent = btn.getAttribute("data-flow-intent");
          setFlowButtonState("data-flow-intent", flow.intent);
        });
      });

      $("flowSilly").addEventListener("change", () => flow.silly = $("flowSilly").value);
      $("flowReturn").addEventListener("change", () => flow.onlyReturn = $("flowReturn").value);
      $("flowQuality").addEventListener("change", () => flow.quality = $("flowQuality").value);

      $("runSuggestBtn").addEventListener("click", () => renderSuggestions());
      $("resetFlowBtn").addEventListener("click", () => resetFlow());

      // init visuals
      resetFlow();
      renderVibePicker();
      renderChosenVibes();
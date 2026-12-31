// 客服分區名冊：縣市 → 專員。之後若要調整負責範圍，只改這一份。
export const SPECIALISTS = [
  { name: "唐郁琳", counties: ["新北市", "桃園市", "基隆市"] },
  { name: "呂佩臻", counties: ["新北市", "臺北市", "宜蘭縣"] },
  { name: "游舒涵", counties: ["臺中市", "彰化縣", "南投縣", "新竹縣", "新竹市"] },
  { name: "蔡佳穎", counties: ["臺中市", "彰化縣", "南投縣"] },
  { name: "李曉晶", counties: ["臺南市", "嘉義縣", "嘉義市"] },
  { name: "陳怡均", counties: ["高雄市"] }
];

export const TAIWAN_COUNTIES = [
  "臺北市", "新北市", "桃園市", "臺中市", "臺南市", "高雄市",
  "基隆市", "新竹市", "嘉義市",
  "新竹縣", "苗栗縣", "彰化縣", "南投縣", "雲林縣", "嘉義縣",
  "屏東縣", "宜蘭縣", "花蓮縣", "臺東縣", "澎湖縣", "金門縣", "連江縣"
];

const SHORT_FORMS = {
  竹縣: "新竹縣",
  竹市: "新竹市"
};

const ROSTER_COUNTIES = new Set(SPECIALISTS.flatMap((item) => item.counties));

export function publicRoster() {
  return {
    specialists: SPECIALISTS.map((item) => ({ name: item.name, counties: [...item.counties] })),
    counties: [...TAIWAN_COUNTIES],
    rosterCounties: [...ROSTER_COUNTIES]
  };
}

export function normalizeText(value) {
  return String(value || "")
    .replace(/台/g, "臺")
    .replace(/[\s\u3000]/g, "")
    .trim();
}

export function specialistByName(name) {
  const needle = String(name || "").trim();
  return SPECIALISTS.find((item) => item.name === needle) || null;
}

export function countiesForSpecialist(name) {
  return specialistByName(name)?.counties.slice() || [];
}

export function specialistsForCounty(county) {
  const canonical = parseCounty(county);
  if (!canonical || !ROSTER_COUNTIES.has(canonical)) return [];
  return SPECIALISTS.filter((item) => item.counties.includes(canonical)).map((item) => item.name);
}

export function isRosterCounty(county) {
  const canonical = parseCounty(county);
  return Boolean(canonical && ROSTER_COUNTIES.has(canonical));
}

export function isPublicCounty(county) {
  return !isRosterCounty(county);
}

// Accept a county name or a full address and return the canonical 縣市, or "".
export function parseCounty(input) {
  const text = normalizeText(input);
  if (!text) return "";
  if (SHORT_FORMS[text]) return SHORT_FORMS[text];
  if (TAIWAN_COUNTIES.includes(text)) return text;

  const patterns = [
    ...TAIWAN_COUNTIES.map((county) => [county, county]),
    ...Object.entries(SHORT_FORMS)
  ].sort((a, b) => b[0].length - a[0].length);

  for (const [pattern, county] of patterns) {
    if (text.includes(pattern)) return county;
  }
  return "";
}

export function resolveStaffRegion(user, assignedSpecialist = "") {
  const assigned = specialistByName(assignedSpecialist);
  const byDisplay = specialistByName(user?.displayName);
  const specialist = assigned || byDisplay;
  if (!specialist) {
    return {
      specialist: "",
      counties: [],
      onRoster: false,
      defaultView: "all"
    };
  }
  return {
    specialist: specialist.name,
    counties: [...specialist.counties],
    onRoster: true,
    defaultView: "mine"
  };
}

export function threadOwner(thread) {
  return String(thread?.claimedBy || thread?.claimed_by || thread?.assignee || "").trim();
}

export function ownerMatchesStaff(owner, staff, user) {
  const value = normalizeOwner(owner);
  if (!value) return false;
  const names = [staff?.specialist, user?.displayName, user?.username]
    .map(normalizeOwner)
    .filter(Boolean);
  return names.some((name) => value === name || value.includes(name) || name.includes(value));
}

function normalizeOwner(value) {
  return String(value || "")
    .replace(/（admin）|\(admin\)/g, "")
    .replace(/\s/g, "")
    .trim();
}

export function threadCounty(thread) {
  return parseCounty(thread?.county || "");
}

export function threadInView(thread, view, staff, user) {
  const chosen = String(view || staff?.defaultView || "all");
  const county = threadCounty(thread);
  const owner = threadOwner(thread);
  const ownedByMe = ownerMatchesStaff(owner, staff, user);
  const publicArea = isPublicCounty(county);

  if (chosen === "all") return true;
  if (chosen === "public") return publicArea;
  if (chosen === "mine") {
    if (ownedByMe) return true;
    if (!staff?.onRoster) return true;
    if (publicArea) return false;
    if (!staff.counties.includes(county)) return false;
    if (owner && !ownedByMe) return false;
    return true;
  }
  if (chosen.startsWith("specialist:")) {
    const name = chosen.slice("specialist:".length);
    const target = resolveStaffRegion({ displayName: name }, name);
    return threadInView(thread, "mine", target, { displayName: name, username: name });
  }
  if (chosen.startsWith("county:")) {
    return county === parseCounty(chosen.slice("county:".length));
  }
  return true;
}

export function filterThreadsForView(threads, view, staff, user) {
  return (threads || []).filter((thread) => threadInView(thread, view, staff, user));
}

export const ACCOUNT_ROLES = ["staff", "supervisor", "admin"];

export const ROLE_LABELS = {
  staff: "區域客服",
  supervisor: "區域主管",
  admin: "管理員"
};

export function normalizeAccountRole(role) {
  const value = String(role || "").trim();
  if (value === "admin") return "admin";
  if (value === "supervisor") return "supervisor";
  return "staff";
}

export function parseCountyList(value) {
  let items = value;
  if (typeof value === "string") {
    const text = value.trim();
    if (!text) return [];
    try {
      items = JSON.parse(text);
    } catch {
      items = text.split(/[,，]/);
    }
  }
  if (!Array.isArray(items)) return [];
  const out = [];
  for (const item of items) {
    const county = parseCounty(item);
    if (county && TAIWAN_COUNTIES.includes(county) && !out.includes(county)) out.push(county);
  }
  return out;
}

export function accessForUser(user, routing) {
  const role = normalizeAccountRole(user?.role);
  if (role === "admin") {
    return { role, counties: [...TAIWAN_COUNTIES], unrestricted: true, unmapped: false };
  }
  const counties = role === "supervisor"
    ? parseCountyList(user?.supervisorCounties ?? routing?.supervisorCounties ?? routing?.counties)
    : [...(routing?.counties || [])];
  return {
    role,
    counties,
    unrestricted: false,
    unmapped: counties.length === 0
  };
}

export function threadAllowed(thread, user, routing) {
  if (!user) return true;
  const access = accessForUser(user, routing);
  if (access.unrestricted) return true;
  const county = threadCounty(thread);
  if (isPublicCounty(county)) return true;
  if (ownerMatchesStaff(threadOwner(thread), routing, user)) return true;
  return access.counties.includes(county);
}

export function filterThreadsForAccess(threads, user, routing) {
  if (!user) return threads || [];
  return (threads || []).filter((thread) => threadAllowed(thread, user, routing));
}

export function canReassignThreads(user) {
  const role = normalizeAccountRole(user?.role);
  return role === "admin" || role === "supervisor";
}

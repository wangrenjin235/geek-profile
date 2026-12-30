const ALLOWED_THEMES = new Set(["emerald", "cyan", "amber", "violet"]);
const MAX_ARRAY_ITEMS = 50;

function isPlainObject(val) {
  return Boolean(val) && typeof val === "object" && !Array.isArray(val);
}

export function isSafeUrl(url, { allowMailto = true } = {}) {
  if (typeof url !== "string") return false;
  const trimmed = url.trim();
  if (!trimmed) return true;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") return true;
    return allowMailto && parsed.protocol === "mailto:";
  } catch {
    return false;
  }
}

function readStr(obj, key, { max = 200, fallback = "", required = false } = {}) {
  const raw = obj?.[key];
  if (raw === undefined || raw === null) {
    if (required) return { error: `缺少必填字段: ${key}` };
    return { value: fallback };
  }
  if (typeof raw !== "string") {
    return { error: `字段类型错误（需为字符串）: ${key}` };
  }
  const trimmed = raw.trim();
  if (required && !trimmed) {
    return { error: `字段不能为空: ${key}` };
  }
  if (trimmed.length > max) {
    return { error: `字段长度超过限制 (${max}): ${key}` };
  }
  return { value: trimmed };
}

function readSafeUrl(obj, key, { max = 1000, fallback = "", allowMailto = true } = {}) {
  const r = readStr(obj, key, { max, fallback });
  if (r.error) return r;
  if (!isSafeUrl(r.value, { allowMailto })) {
    const hint = allowMailto ? "http/https/mailto" : "http/https";
    return { error: `链接协议不安全或格式无效（仅支持 ${hint}）: ${key}` };
  }
  return r;
}

function readStrArray(raw, fieldName, { maxItems = MAX_ARRAY_ITEMS, maxLen = 500 } = {}) {
  if (raw === undefined || raw === null) return { value: [] };
  if (!Array.isArray(raw)) return { error: `字段类型错误（需为数组）: ${fieldName}` };
  if (raw.length > maxItems) return { error: `列表数量超过上限 (${maxItems}): ${fieldName}` };

  const out = [];
  for (const item of raw) {
    if (typeof item !== "string") {
      return { error: `列表元素必须为字符串: ${fieldName}` };
    }
    const trimmed = item.trim();
    if (!trimmed) continue;
    if (trimmed.length > maxLen) {
      return { error: `列表元素长度超过限制 (${maxLen}): ${fieldName}` };
    }
    out.push(trimmed);
  }
  return { value: out };
}

export function validateAndNormalizeConfig(input) {
  if (!isPlainObject(input)) {
    return { ok: false, error: "配置内容必须为 JSON 对象" };
  }

  // 1. terminal
  const termIn = input.terminal ?? {};
  if (!isPlainObject(termIn)) return { ok: false, error: "terminal 必须为对象" };

  const tUser = readStr(termIn, "user", { max: 40, fallback: "user" });
  const tHost = readStr(termIn, "host", { max: 60, fallback: "dev" });
  const tTheme = readStr(termIn, "defaultTheme", { max: 20, fallback: "emerald" });
  const tWelcome = readStrArray(termIn.welcomeLines, "terminal.welcomeLines", { maxItems: 20, maxLen: 300 });
  for (const r of [tUser, tHost, tTheme, tWelcome]) {
    if (r.error) return { ok: false, error: r.error };
  }
  const themeVal = tTheme.value || "emerald";
  if (!ALLOWED_THEMES.has(themeVal)) {
    return { ok: false, error: `不支持的默认主题: ${themeVal}` };
  }

  // 2. profile
  const profIn = input.profile ?? {};
  if (!isPlainObject(profIn)) return { ok: false, error: "profile 必须为对象" };

  const pName = readStr(profIn, "name", { max: 80, required: true });
  const pHandle = readStr(profIn, "handle", { max: 80, fallback: "" });
  const pTitle = readStr(profIn, "title", { max: 160, fallback: "" });
  const pTagline = readStr(profIn, "tagline", { max: 500, fallback: "" });
  const pLocation = readStr(profIn, "location", { max: 120, fallback: "" });
  const pStatus = readStr(profIn, "status", { max: 120, fallback: "ONLINE" });
  const pAvatarText = readStr(profIn, "avatarText", { max: 8, fallback: "" });
  const pAvatarUrl = readSafeUrl(profIn, "avatarUrl", { allowMailto: false });
  const pEmail = readStr(profIn, "email", { max: 160, fallback: "" });
  const pWebsite = readSafeUrl(profIn, "website");
  const pGithub = readSafeUrl(profIn, "github");
  const pTyping = readStrArray(profIn.typingPhrases, "profile.typingPhrases", { maxItems: 20, maxLen: 240 });

  for (const r of [
    pName, pHandle, pTitle, pTagline, pLocation, pStatus,
    pAvatarText, pAvatarUrl, pEmail, pWebsite, pGithub, pTyping,
  ]) {
    if (r.error) return { ok: false, error: r.error };
  }

  const rawSpecs = profIn.specs ?? [];
  if (!Array.isArray(rawSpecs)) return { ok: false, error: "profile.specs 必须为数组" };
  if (rawSpecs.length > MAX_ARRAY_ITEMS) return { ok: false, error: "profile.specs 数量超过上限" };
  const specs = [];
  for (const s of rawSpecs) {
    if (!isPlainObject(s)) return { ok: false, error: "profile.specs 元素必须为对象" };
    const k = readStr(s, "key", { max: 40 });
    const v = readStr(s, "value", { max: 200 });
    if (k.error) return { ok: false, error: k.error };
    if (v.error) return { ok: false, error: v.error };
    if (!k.value && !v.value) continue;
    specs.push({ key: k.value, value: v.value });
  }

  // 3. socials
  const rawSocials = input.socials ?? [];
  if (!Array.isArray(rawSocials)) return { ok: false, error: "socials 必须为数组" };
  if (rawSocials.length > MAX_ARRAY_ITEMS) return { ok: false, error: "socials 数量超过上限" };
  const socials = [];
  for (const item of rawSocials) {
    if (!isPlainObject(item)) return { ok: false, error: "socials 元素必须为对象" };
    const label = readStr(item, "label", { max: 60 });
    const value = readStr(item, "value", { max: 200 });
    const url = readSafeUrl(item, "url");
    const copyValue = readStr(item, "copyValue", { max: 200 });
    const icon = readStr(item, "icon", { max: 40 });
    for (const r of [label, value, url, copyValue, icon]) {
      if (r.error) return { ok: false, error: r.error };
    }
    if (!label.value && !value.value) continue;
    const entry = {
      label: label.value,
      value: value.value,
      url: url.value,
      icon: icon.value,
    };
    if (copyValue.value) entry.copyValue = copyValue.value;
    socials.push(entry);
  }

  // 4. services
  const rawServices = input.services ?? [];
  if (!Array.isArray(rawServices)) return { ok: false, error: "services 必须为数组" };
  if (rawServices.length > MAX_ARRAY_ITEMS) return { ok: false, error: "services 数量超过上限" };
  const services = [];
  for (const item of rawServices) {
    if (!isPlainObject(item)) return { ok: false, error: "services 元素必须为对象" };
    const name = readStr(item, "name", { max: 80 });
    const path = readStr(item, "path", { max: 80 });
    const desc = readStr(item, "desc", { max: 500 });
    const url = readSafeUrl(item, "url");
    const tag = readStr(item, "tag", { max: 60 });
    const status = readStr(item, "status", { max: 30, fallback: "UP" });
    for (const r of [name, path, desc, url, tag, status]) {
      if (r.error) return { ok: false, error: r.error };
    }
    if (!name.value && !url.value) continue;
    services.push({
      name: name.value,
      path: path.value,
      desc: desc.value,
      url: url.value,
      tag: tag.value,
      status: status.value || "UP",
    });
  }

  // 5. resume
  const resIn = input.resume ?? {};
  if (!isPlainObject(resIn)) return { ok: false, error: "resume 必须为对象" };
  const rSummary = readStr(resIn, "summary", { max: 5000, fallback: "" });
  if (rSummary.error) return { ok: false, error: rSummary.error };

  // resume.skills
  const rawSkills = resIn.skills ?? [];
  if (!Array.isArray(rawSkills)) return { ok: false, error: "resume.skills 必须为数组" };
  if (rawSkills.length > MAX_ARRAY_ITEMS) return { ok: false, error: "resume.skills 数量超过上限" };
  const skills = [];
  for (const g of rawSkills) {
    if (!isPlainObject(g)) return { ok: false, error: "resume.skills 元素必须为对象" };
    const category = readStr(g, "category", { max: 100 });
    const items = readStrArray(g.items, "resume.skills.items", { maxItems: MAX_ARRAY_ITEMS, maxLen: 100 });
    if (category.error) return { ok: false, error: category.error };
    if (items.error) return { ok: false, error: items.error };
    if (!category.value && items.value.length === 0) continue;
    skills.push({ category: category.value, items: items.value });
  }

  // resume.experience
  const rawExp = resIn.experience ?? [];
  if (!Array.isArray(rawExp)) return { ok: false, error: "resume.experience 必须为数组" };
  if (rawExp.length > MAX_ARRAY_ITEMS) return { ok: false, error: "resume.experience 数量超过上限" };
  const experience = [];
  for (const exp of rawExp) {
    if (!isPlainObject(exp)) return { ok: false, error: "resume.experience 元素必须为对象" };
    const company = readStr(exp, "company", { max: 120 });
    const role = readStr(exp, "role", { max: 120 });
    const period = readStr(exp, "period", { max: 80 });
    const location = readStr(exp, "location", { max: 80 });
    const highlights = readStrArray(exp.highlights, "resume.experience.highlights", { maxItems: 30, maxLen: 500 });
    for (const r of [company, role, period, location, highlights]) {
      if (r.error) return { ok: false, error: r.error };
    }
    if (!company.value && !role.value) continue;
    experience.push({
      company: company.value,
      role: role.value,
      period: period.value,
      location: location.value,
      highlights: highlights.value,
    });
  }

  // resume.projects
  const rawProj = resIn.projects ?? [];
  if (!Array.isArray(rawProj)) return { ok: false, error: "resume.projects 必须为数组" };
  if (rawProj.length > MAX_ARRAY_ITEMS) return { ok: false, error: "resume.projects 数量超过上限" };
  const projects = [];
  for (const proj of rawProj) {
    if (!isPlainObject(proj)) return { ok: false, error: "resume.projects 元素必须为对象" };
    const name = readStr(proj, "name", { max: 120 });
    const role = readStr(proj, "role", { max: 100 });
    const period = readStr(proj, "period", { max: 80 });
    const tech = readStrArray(proj.tech, "resume.projects.tech", { maxItems: 30, maxLen: 80 });
    const url = readSafeUrl(proj, "url");
    const description = readStr(proj, "description", { max: 1500 });
    const highlights = readStrArray(proj.highlights, "resume.projects.highlights", { maxItems: 30, maxLen: 500 });
    for (const r of [name, role, period, tech, url, description, highlights]) {
      if (r.error) return { ok: false, error: r.error };
    }
    if (!name.value && !description.value) continue;
    projects.push({
      name: name.value,
      role: role.value,
      period: period.value,
      tech: tech.value,
      url: url.value,
      description: description.value,
      highlights: highlights.value,
    });
  }

  // resume.education
  const rawEdu = resIn.education ?? [];
  if (!Array.isArray(rawEdu)) return { ok: false, error: "resume.education 必须为数组" };
  if (rawEdu.length > MAX_ARRAY_ITEMS) return { ok: false, error: "resume.education 数量超过上限" };
  const education = [];
  for (const edu of rawEdu) {
    if (!isPlainObject(edu)) return { ok: false, error: "resume.education 元素必须为对象" };
    const school = readStr(edu, "school", { max: 120 });
    const degree = readStr(edu, "degree", { max: 120 });
    const period = readStr(edu, "period", { max: 80 });
    const note = readStr(edu, "note", { max: 500 });
    for (const r of [school, degree, period, note]) {
      if (r.error) return { ok: false, error: r.error };
    }
    if (!school.value && !degree.value) continue;
    education.push({
      school: school.value,
      degree: degree.value,
      period: period.value,
      note: note.value,
    });
  }

  // 6. now (optional: current focus & dynamic items)
  let nowSection;
  if (input.now !== undefined && input.now !== null) {
    if (!isPlainObject(input.now)) return { ok: false, error: "now 必须为对象" };
    const nUpdated = readStr(input.now, "updated", { max: 40, fallback: "" });
    const nFocus = readStr(input.now, "focus", { max: 200, fallback: "" });
    if (nUpdated.error) return { ok: false, error: nUpdated.error };
    if (nFocus.error) return { ok: false, error: nFocus.error };

    const rawNowItems = input.now.items ?? [];
    if (!Array.isArray(rawNowItems)) return { ok: false, error: "now.items 必须为数组" };
    if (rawNowItems.length > 20) return { ok: false, error: "now.items 数量超过上限 (20)" };
    const nowItems = [];
    for (const item of rawNowItems) {
      if (!isPlainObject(item)) return { ok: false, error: "now.items 元素必须为对象" };
      const tag = readStr(item, "tag", { max: 30 });
      const text = readStr(item, "text", { max: 240 });
      if (tag.error) return { ok: false, error: tag.error };
      if (text.error) return { ok: false, error: text.error };
      if (!tag.value && !text.value) continue;
      nowItems.push({ tag: tag.value, text: text.value });
    }
    nowSection = {
      updated: nUpdated.value,
      focus: nFocus.value,
      items: nowItems,
    };
  }

  const normalizedData = {
    terminal: {
      user: tUser.value || "user",
      host: tHost.value || "dev",
      defaultTheme: themeVal,
      welcomeLines: tWelcome.value,
    },
    profile: {
      name: pName.value,
      handle: pHandle.value,
      title: pTitle.value,
      tagline: pTagline.value,
      location: pLocation.value,
      status: pStatus.value || "ONLINE",
      avatarText: pAvatarText.value || Array.from(pName.value)[0] || "U",
      avatarUrl: pAvatarUrl.value,
      email: pEmail.value,
      website: pWebsite.value,
      github: pGithub.value,
      typingPhrases: pTyping.value,
      specs,
    },
    socials,
    services,
    resume: {
      summary: rSummary.value,
      skills,
      experience,
      projects,
      education,
    },
  };
  if (nowSection) {
    normalizedData.now = nowSection;
  }

  return {
    ok: true,
    data: normalizedData,
  };
}

export function validateGuestbookEntry(input) {
  if (!isPlainObject(input)) {
    return { ok: false, error: "留言内容必须为 JSON 对象" };
  }
  const nickname = readStr(input, "nickname", { max: 30, required: true });
  const message = readStr(input, "message", { max: 240, required: true });
  const tag = readStr(input, "tag", { max: 16, fallback: "" });
  for (const r of [nickname, message, tag]) {
    if (r.error) return { ok: false, error: r.error };
  }
  return {
    ok: true,
    data: {
      nickname: nickname.value,
      message: message.value,
      tag: tag.value,
    },
  };
}

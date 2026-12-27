/* 日历 · 展示版
 * - 只展示，不新建日程
 * - 农历 / 节气 / 节日 / 数九 来自本地 lib/lunar.min.js（lunar-javascript v1.7.9 压缩版）
 * - 天气：IP 定位 + Open-Meteo 预报（无需 Key）
 */
(() => {
  'use strict';

  /* ================= 工具 ================= */
  const $ = (s) => document.querySelector(s);
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseYmd = (s) => {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d);
  };
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const startOfWeek = (d) => addDays(d, -((d.getDay() + 6) % 7)); // 周一为一周起点
  const monthStart = (d) => new Date(d.getFullYear(), d.getMonth(), 1);
  const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const todayDate = () => {
    const n = new Date();
    return new Date(n.getFullYear(), n.getMonth(), n.getDate());
  };
  const weekdayCn = (d) => '周' + '一二三四五六日'[(d.getDay() + 6) % 7];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // 周序号：与手机日历一致（周一起始，含 1 月 1 日的那一周为第 1 周）
  function weekNo(date) {
    const mon = startOfWeek(date);
    const sun = addDays(mon, 6);
    const year = sun.getFullYear();
    const firstMon = startOfWeek(new Date(year, 0, 1));
    return Math.round((mon - firstMon) / (7 * 86400000)) + 1;
  }

  const readJSON = (key) => {
    try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; }
  };
  const writeJSON = (key, val) => {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { /* 忽略 */ }
  };

  /* ================= 农历 ================= */
  const LUNAR_OK = Boolean(window.Lunar && typeof window.Lunar.fromDate === 'function'
    && window.Solar && typeof window.Solar.fromDate === 'function');
  const lunarCache = new Map();
  const solsticeCache = new Map();

  // 农历库里没有、但手机日历会显示的节日
  const CUSTOM_FESTIVALS = {
    '01-01': '元旦',
    '02-14': '情人节',
    '03-08': '妇女节',
    '03-12': '植树节',
    '04-01': '愚人节',
    '05-01': '劳动节',
    '05-04': '青年节',
    '06-01': '儿童节',
    '07-01': '建党节',
    '08-01': '建军节',
    '09-10': '教师节',
    '10-01': '国庆节',
    '12-13': '国家公祭日',
    '12-20': '澳门回归',
    '12-24': '平安夜',
  };

  function winterSolstice(year) {
    if (solsticeCache.has(year)) return solsticeCache.get(year);
    let found = null;
    if (LUNAR_OK) {
      for (let day = 10; day <= 25; day++) {
        const d = new Date(year, 11, day);
        try {
          if (window.Lunar.fromDate(d).getJieQi() === '冬至') { found = d; break; }
        } catch (e) { /* 忽略 */ }
      }
    }
    solsticeCache.set(year, found);
    return found;
  }

  // 数九：冬至起每九天为「一九、二九……」只在起始日显示
  function shujiu(date) {
    for (const year of [date.getFullYear(), date.getFullYear() - 1]) {
      const ws = winterSolstice(year);
      if (!ws) continue;
      const diff = Math.round((date - ws) / 86400000);
      if (diff >= 0 && diff <= 72 && diff % 9 === 0) {
        return '一二三四五六七八九'[diff / 9] + '九天';
      }
    }
    return '';
  }

  function lunarOf(date) {
    const key = ymd(date);
    if (lunarCache.has(key)) return lunarCache.get(key);

    const info = { sub: '', kind: '', lunarText: '', festival: '', jieqi: '', gzY: '', gzM: '', gzD: '' };
    if (LUNAR_OK) {
      try {
        const lunar = window.Lunar.fromDate(date);
        const solar = window.Solar.fromDate(date);
        const dayCn = lunar.getDayInChinese();
        const monthCn = lunar.getMonthInChinese();

        info.lunarText = monthCn + '月' + dayCn;
        info.gzY = lunar.getYearInGanZhi();
        info.gzM = lunar.getMonthInGanZhi();
        info.gzD = lunar.getDayInGanZhi();

        const custom = CUSTOM_FESTIVALS[`${pad(date.getMonth() + 1)}-${pad(date.getDate())}`];
        const solarFest = (solar.getFestivals && solar.getFestivals()[0]) || '';
        const lunarFest = (lunar.getFestivals && lunar.getFestivals()[0]) || '';
        const festival = custom || solarFest || lunarFest;
        const jieqi = lunar.getJieQi() || '';

        info.festival = festival;
        info.jieqi = jieqi;

        if (festival) {
          info.sub = festival;
          info.kind = 'fest';
        } else if (jieqi) {
          info.sub = jieqi;
          info.kind = 'jq';
        } else {
          const sj = shujiu(date);
          if (sj) { info.sub = sj; info.kind = 'jq'; }
          else if (dayCn === '初一') { info.sub = monthCn + '月'; }
          else { info.sub = dayCn; }
        }
      } catch (e) {
        // 农历库异常时退化为公历
      }
    }
    lunarCache.set(key, info);
    return info;
  }

  /* ================= 法定节假日（远程权威数据优先，本地表兜底） =================
   * 农历/节气由 lib/lunar.min.js 本地算（算法推导，不会过期）；
   * 放假与调休每年由国务院公告，硬编码会过期，所以改成按年拉取社区维护的权威数据：
   *   1) holiday-cn（jsDelivr，按年 JSON，数据源为国务院公告）→ 2) timor.tech 接口
   *   → 3) lunar.min.js 自带 HolidayUtil（2020–2027）兜底
   * 结果按年写 localStorage，7 天内直接用缓存，断网也能正常显示。
   */
  const HolidayUtil = window.HolidayUtil || null;
  const HOLIDAY_KEY = 'calendar:holiday:v2';
  const HOLIDAY_TTL = 7 * 24 * 60 * 60 * 1000;
  const holidayStore = readJSON(HOLIDAY_KEY) || {};
  const holidayYears = new Map(); // year -> { days: Map|null, src, ts }
  const holidayPending = new Map();
  const holidayCache = new Map(); // 本地表按日缓存

  const HOLIDAY_SRC = [
    {
      name: 'holiday-cn',
      url: (y) => `https://cdn.jsdelivr.net/gh/NateScarlet/holiday-cn@master/${y}.json`,
      parse: (json) => {
        const days = new Map();
        (json && json.days ? json.days : []).forEach((d) => {
          if (d && d.date) days.set(d.date, { name: d.name || '法定假期', work: !d.isOffDay });
        });
        return days;
      },
    },
    {
      name: 'timor.tech',
      url: (y) => `https://timor.tech/api/holiday/year/${y}`,
      parse: (json, y) => {
        if (!json || json.code !== 0 || !json.holiday) return new Map();
        const days = new Map();
        Object.keys(json.holiday).forEach((k) => {
          const v = json.holiday[k];
          if (!v) return;
          const date = v.date || `${y}-${k}`;
          days.set(date, { name: v.name || '法定假期', work: !v.holiday });
        });
        return days;
      },
    },
  ];

  // 本地兜底（lunar.min.js 内置表）
  function localHolidayOf(key) {
    if (!HolidayUtil) return null;
    if (holidayCache.has(key)) return holidayCache.get(key);
    let res = null;
    try {
      const h = HolidayUtil.getHoliday(key);
      if (h) res = { name: h.getName(), work: h.isWork(), target: h.getTarget() };
    } catch (e) { /* 忽略 */ }
    holidayCache.set(key, res);
    return res;
  }

  function saveHolidayYear(year, rec) {
    if (!rec.days) return;
    const days = {};
    rec.days.forEach((v, k) => { days[k] = [v.name, v.work ? 1 : 0]; });
    holidayStore[year] = { ts: rec.ts, src: rec.src, days };
    writeJSON(HOLIDAY_KEY, holidayStore);
  }

  async function ensureHolidayYear(year) {
    const done = holidayYears.get(year);
    if (done) return done;
    if (holidayPending.has(year)) return holidayPending.get(year);

    const cached = holidayStore[year];
    if (cached && cached.days && Date.now() - (cached.ts || 0) < HOLIDAY_TTL) {
      const days = new Map(Object.keys(cached.days).map((k) => {
        const v = cached.days[k];
        return [k, { name: v[0], work: !!v[1] }];
      }));
      const rec = { days, src: cached.src || 'cache', ts: cached.ts };
      holidayYears.set(year, rec);
      return rec;
    }

    const job = (async () => {
      for (const src of HOLIDAY_SRC) {
        try {
          const json = await fetchJSON(src.url(year));
          const days = src.parse(json, year);
          if (days && days.size) {
            const rec = { days, src: src.name, ts: Date.now() };
            holidayYears.set(year, rec);
            saveHolidayYear(year, rec);
            render();
            return rec;
          }
        } catch (e) {
          console.warn(`[calendar] ${src.name} ${year} 节假日拉取失败`, e && e.message);
        }
      }
      // 全部失败：标记该年走本地表，避免反复请求
      const rec = { days: null, src: 'local', ts: Date.now() };
      holidayYears.set(year, rec);
      render();
      return rec;
    })();

    holidayPending.set(year, job);
    try {
      return await job;
    } finally {
      holidayPending.delete(year);
    }
  }

  function holidayOf(date) {
    const key = ymd(date);
    const year = date.getFullYear();
    const rec = holidayYears.get(year);
    if (rec && rec.days) return rec.days.get(key) || null; // 远程数据完整，没有就是普通工作日
    ensureHolidayYear(year); // 未加载/失败：先用本地表，同时异步拉取
    return localHolidayOf(key);
  }

  // 连续放假区间（只统计非调休日，按同一节日名合并）
  function holidayRange(date) {
    const h = holidayOf(date);
    if (!h || h.work) return null;
    let start = date;
    let end = date;
    for (let i = 0; i < 20; i++) {
      const p = holidayOf(addDays(start, -1));
      if (p && !p.work && p.name === h.name) start = addDays(start, -1);
      else break;
    }
    for (let i = 0; i < 20; i++) {
      const n = holidayOf(addDays(end, 1));
      if (n && !n.work && n.name === h.name) end = addDays(end, 1);
      else break;
    }
    return { name: h.name, start, end, days: Math.round((end - start) / 86400000) + 1 };
  }

  /* ================= 天气 ================= */
  const LOC_KEY = 'calendar:loc:v1';
  const WX_KEY = 'calendar:wx:v2';   // v2：新增体感/降水/风速/紫外线/日出日落
  const WX_TTL = 30 * 60 * 1000;       // 天气缓存 30 分钟
  const LOC_TTL = 24 * 60 * 60 * 1000; // 定位缓存 24 小时

  const WMO = { 0: ['☀️', '晴'], 1: ['🌤️', '晴间多云'], 2: ['⛅', '多云'], 3: ['☁️', '阴'],
    45: ['🌫️', '雾'], 48: ['🌫️', '雾凇'],
    51: ['🌦️', '毛毛雨'], 53: ['🌦️', '毛毛雨'], 55: ['🌧️', '细雨'], 56: ['🌧️', '冻雨'], 57: ['🌧️', '冻雨'],
    61: ['🌧️', '小雨'], 63: ['🌧️', '中雨'], 65: ['🌧️', '大雨'], 66: ['🌧️', '冻雨'], 67: ['🌧️', '冻雨'],
    71: ['🌨️', '小雪'], 73: ['🌨️', '中雪'], 75: ['❄️', '大雪'], 77: ['🌨️', '雪粒'],
    80: ['🌦️', '阵雨'], 81: ['🌧️', '阵雨'], 82: ['⛈️', '强阵雨'],
    85: ['🌨️', '阵雪'], 86: ['❄️', '阵雪'],
    95: ['⛈️', '雷阵雨'], 96: ['⛈️', '雷阵雨'], 99: ['⛈️', '雷暴冰雹'],
  };

  const weather = {
    byDate: new Map(),
    city: '',
    region: '',
    ts: 0,
    status: 'idle', // idle | loading | ok | error
    fallbackLoc: false,
  };

  async function fetchJSON(url, timeout = 8000) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    try {
      const res = await fetch(url, { signal: ctrl.signal, cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  const CN_CITY = {
    Shanghai: '上海', Beijing: '北京', Shenzhen: '深圳', Guangzhou: '广州', Hangzhou: '杭州',
    Chengdu: '成都', Wuhan: '武汉', Nanjing: '南京', Suzhou: '苏州', Tianjin: '天津',
    Chongqing: '重庆', "Xi'an": '西安', Xian: '西安', Changsha: '长沙', Zhengzhou: '郑州',
    Qingdao: '青岛', Dalian: '大连', Xiamen: '厦门', Fuzhou: '福州', Kunming: '昆明',
    Hefei: '合肥', Jinan: '济南', Shenyang: '沈阳', Harbin: '哈尔滨', Changchun: '长春',
    Shijiazhuang: '石家庄', Nanchang: '南昌', Nanning: '南宁', Guiyang: '贵阳', Taiyuan: '太原',
    Lanzhou: '兰州', Urumqi: '乌鲁木齐', Hohhot: '呼和浩特', Yinchuan: '银川', Xining: '西宁',
    Haikou: '海口', Sanya: '三亚', Wuxi: '无锡', Ningbo: '宁波', Wenzhou: '温州',
    Foshan: '佛山', Dongguan: '东莞', Zhuhai: '珠海', Zhongshan: '中山', Huizhou: '惠州',
    Jiangsu: '江苏', Zhejiang: '浙江', Guangdong: '广东', Sichuan: '四川', Hubei: '湖北',
    Hunan: '湖南', Shandong: '山东', Fujian: '福建', Henan: '河南', Hebei: '河北',
    Liaoning: '辽宁', Anhui: '安徽', Jiangxi: '江西', Shanxi: '山西', Shaanxi: '陕西',
  };

  function localizeCity(name) {
    if (!name) return '';
    const raw = String(name).trim();
    if (/[\u4e00-\u9fa5]/.test(raw)) return raw;
    const key = raw.toLowerCase();
    for (const [en, cn] of Object.entries(CN_CITY)) {
      if (en.toLowerCase() === key) return cn;
    }
    return raw;
  }

  async function reverseCity(lat, lon) {
    try {
      const d = await fetchJSON(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}&accept-language=zh-CN&zoom=10`,
        5000
      );
      const a = d && d.address;
      if (!a) return '';
      return a.city || a.town || a.county || a.city_district || a.state || '';
    } catch (e) {
      return '';
    }
  }

  async function locate() {
    const cached = readJSON(LOC_KEY);
    if (cached && cached.ts && Date.now() - cached.ts < LOC_TTL && cached.lat) {
      cached.city = localizeCity(cached.city);
      cached.region = localizeCity(cached.region);
      return cached;
    }

    const providers = [
      {
        url: 'https://ipwho.is/',
        pick: (d) => (d && d.success !== false && d.latitude ? { city: d.city, region: d.region, lat: d.latitude, lon: d.longitude } : null),
      },
      {
        url: 'https://ipapi.co/json/',
        pick: (d) => (d && d.latitude ? { city: d.city, region: d.region, lat: d.latitude, lon: d.longitude } : null),
      },
      {
        url: 'https://api.ip.sb/geoip',
        pick: (d) => (d && d.latitude ? { city: d.city, region: d.region, lat: d.latitude, lon: d.longitude } : null),
      },
    ];

    for (const p of providers) {
      try {
        const data = await fetchJSON(p.url, 6000);
        const hit = p.pick(data);
        if (hit) {
          hit.city = localizeCity(hit.city);
          hit.region = localizeCity(hit.region);
          if (!/[\u4e00-\u9fa5]/.test(hit.city || '')) {
            const cn = await reverseCity(hit.lat, hit.lon);
            if (cn) hit.city = cn;
          }
          hit.ts = Date.now();
          writeJSON(LOC_KEY, hit);
          return hit;
        }
      } catch (e) {
        // 换下一个来源
      }
    }
    return { city: '上海', region: '', lat: 31.2304, lon: 121.4737, fallback: true };
  }

  async function loadWeather(force) {
    if (weather.status === 'loading') return;
    if (!force && weather.byDate.size && Date.now() - weather.ts < WX_TTL) return;

    weather.status = 'loading';
    renderHeader();

    try {
      const loc = await locate();
      weather.fallbackLoc = Boolean(loc.fallback);

      const url = 'https://api.open-meteo.com/v1/forecast'
        + `?latitude=${loc.lat}&longitude=${loc.lon}`
        + '&daily=weather_code,temperature_2m_max,temperature_2m_min,'
        + 'apparent_temperature_max,apparent_temperature_min,'
        + 'precipitation_probability_max,wind_speed_10m_max,'
        + 'uv_index_max,sunrise,sunset'
        + '&timezone=auto&forecast_days=16';
      const data = await fetchJSON(url, 10000);

      const daily = data && data.daily;
      if (!daily || !daily.time) throw new Error('天气数据为空');

      const pick = (arr, i) => (Array.isArray(arr) && arr[i] != null ? arr[i] : null);

      weather.byDate.clear();
      daily.time.forEach((t, i) => {
        weather.byDate.set(t, {
          code: daily.weather_code[i],
          max: daily.temperature_2m_max[i],
          min: daily.temperature_2m_min[i],
          feelMax: pick(daily.apparent_temperature_max, i),
          feelMin: pick(daily.apparent_temperature_min, i),
          pop: pick(daily.precipitation_probability_max, i),
          wind: pick(daily.wind_speed_10m_max, i),
          uv: pick(daily.uv_index_max, i),
          sunrise: pick(daily.sunrise, i),
          sunset: pick(daily.sunset, i),
        });
      });

      weather.city = loc.city || loc.region || '当前位置';
      weather.region = loc.region || '';
      weather.ts = Date.now();
      weather.status = 'ok';

      writeJSON(WX_KEY, {
        ts: weather.ts,
        city: weather.city,
        region: weather.region,
        fallback: weather.fallbackLoc,
        days: [...weather.byDate.entries()],
      });
    } catch (e) {
      weather.status = 'error';
      // 有旧缓存就先顶上
      if (!weather.byDate.size) loadWeatherCache();
    }

    renderHeader();
    renderView();
    renderAlmanac();
    renderFoot();
  }

  function loadWeatherCache() {
    const cache = readJSON(WX_KEY);
    if (!cache || !Array.isArray(cache.days)) return false;
    weather.byDate = new Map(cache.days);
    weather.city = localizeCity(cache.city) || '';
    weather.region = localizeCity(cache.region) || '';
    weather.fallbackLoc = Boolean(cache.fallback);
    weather.ts = cache.ts || 0;
    weather.status = 'ok';
    return true;
  }

  const wxOf = (date) => weather.byDate.get(ymd(date));

  const wxText = (w) => (w ? (WMO[w.code] ? WMO[w.code][1] : '') : '');
  const wxIcon = (w) => (w ? (WMO[w.code] ? WMO[w.code][0] : '·') : '');

  /* ================= 状态 ================= */
  const now = todayDate();
  const state = {
    cursor: monthStart(now),
    view: 'month',
    selected: now,
  };

  /* ================= 渲染：头部 ================= */
  let lastTitleKey = '';
  function renderHeader() {
    const y = state.cursor.getFullYear();
    const showMonth = state.view !== 'year';
    $('#titleYear').textContent = y;
    $('#titleMonth').textContent = state.cursor.getMonth() + 1;
    $('#titleSlash').classList.toggle('hidden', !showMonth);
    $('#titleMonth').classList.toggle('hidden', !showMonth);

    // 年月变化时让标题轻微浮现一次（点日期不触发）
    const titleKey = `${y}-${state.cursor.getMonth()}-${showMonth}`;
    if (titleKey !== lastTitleKey) {
      lastTitleKey = titleKey;
      const t = $('#title');
      t.classList.remove('bump');
      void t.offsetWidth; // 重排一次，保证动画可重播
      t.classList.add('bump');
    }

    const lu = lunarOf(state.selected);
    const sel = state.selected;
    const head = state.view === 'week'
      ? `${sel.getMonth() + 1}月${sel.getDate()}日 · ${weekdayCn(sel)} · 第 ${weekNo(sel)} 周`
      : `${lu.lunarText} · ${lu.gzY}年 · 第 ${weekNo(sel)} 周`;
    $('#headSub').textContent = head;

    // 天气胶囊
    const chip = $('#weatherChip');
    const todayWx = wxOf(now);
    chip.classList.toggle('loading', weather.status === 'loading');
    $('#weatherSpin').hidden = weather.status !== 'loading';

    if (weather.status === 'loading' && !weather.byDate.size) {
      $('#weatherIcon').textContent = '🌤️';
      $('#weatherCity').textContent = '定位中…';
      $('#weatherTemp').textContent = '';
    } else if (weather.byDate.size) {
      $('#weatherIcon').textContent = todayWx ? wxIcon(todayWx) : '🌤️';
      $('#weatherCity').textContent = weather.city || '当前位置';
      $('#weatherTemp').textContent = todayWx ? `${Math.round(todayWx.max)}°` : '';
      chip.title = `${weather.city}${weather.region ? ' · ' + weather.region : ''}｜今日 ${wxText(todayWx) || '—'} ${todayWx ? Math.round(todayWx.min) + '° ~ ' + Math.round(todayWx.max) + '°' : ''}\n点击刷新`;
    } else {
      $('#weatherIcon').textContent = '🌐';
      $('#weatherCity').textContent = '天气不可用';
      $('#weatherTemp').textContent = '';
      chip.title = '点击重试';
    }
  }

  /* ================= 渲染：月视图 ================= */
  let lastMonthKey = '';
  function renderMonth() {
    const y = state.cursor.getFullYear();
    const m = state.cursor.getMonth();
    const first = new Date(y, m, 1);
    const gridStart = startOfWeek(first);

    // 只有真正翻月时才播放格子入场动画
    const monthKey = `${y}-${m}`;
    const enter = monthKey !== lastMonthKey;
    lastMonthKey = monthKey;

    let html = '<div class="weekhead"><span></span>';
    html += ['一', '二', '三', '四', '五', '六', '日'].map((w) => `<span>${w}</span>`).join('');
    html += '</div><div class="month-grid' + (enter ? ' enter' : '') + '">';

    for (let week = 0; week < 6; week++) {
      const ws = addDays(gridStart, week * 7);
      html += `<div class="wk">${weekNo(ws)}<i>周</i></div>`;

      for (let i = 0; i < 7; i++) {
        const d = addDays(ws, i);
        const lu = lunarOf(d);
        const w = wxOf(d);
        const holi = holidayOf(d);
        const cls = ['cell'];
        if (d.getMonth() !== m) cls.push('other');
        if (sameDay(d, now)) cls.push('today');
        if (sameDay(d, state.selected)) cls.push('sel');

        const badge = holi && !holi.work
          ? '<i class="hb">休</i>'
          : (holi && holi.work ? '<i class="hb work">班</i>' : '');

        html += `<button class="${cls.join(' ')}" style="--i:${week + i}" data-date="${ymd(d)}">`
          + badge
          + `<span class="num">${d.getDate()}</span>`
          + `<span class="sub ${lu.kind}">${esc(lu.sub)}</span>`
          + (w ? `<span class="wx"><em>${wxIcon(w)}</em>${Math.round(w.max)}°</span>` : '')
          + '</button>';
      }
    }

    html += '</div>';
    $('#viewMonth').innerHTML = html;
  }

  /* ================= 渲染：周视图 ================= */
  let lastWeekKey = '';
  function renderWeek() {
    const start = startOfWeek(state.selected);

    // 只有换周时才播放入场动画
    const weekKey = ymd(start);
    const enter = weekKey !== lastWeekKey;
    lastWeekKey = weekKey;

    let html = '<div class="week-strip' + (enter ? ' enter' : '') + '">';

    for (let i = 0; i < 7; i++) {
      const d = addDays(start, i);
      const lu = lunarOf(d);
      const w = wxOf(d);
      const cls = ['wcard'];
      if (sameDay(d, now)) cls.push('today');
      if (sameDay(d, state.selected)) cls.push('sel');

      const festText = lu.festival || lu.jieqi || '';
      const holi = holidayOf(d);
      const holiMark = holi ? (holi.work ? '班' : '休') : '';
      const holiCls = holi ? (holi.work ? 'wtag work' : 'wtag') : '';
      const wxBlock = w
        ? `<span class="wwx"><em>${wxIcon(w)}</em><span class="range">${Math.round(w.min)}° / ${Math.round(w.max)}°</span><span>${esc(wxText(w))}</span></span>`
        : '<span class="wwx"><em>·</em><span class="range">暂无预报</span></span>';

      html += `<button class="${cls.join(' ')}" style="--i:${i}" data-date="${ymd(d)}">
        <span class="wd">${weekdayCn(d)}${holiMark ? ` <i class="${holiCls}">${holiMark}</i>` : ''}</span>
        <span class="wnum">${d.getDate()}</span>
        <span class="wlunar">${esc(lu.lunarText)}</span>
        <span class="wfest">${esc(festText)}</span>
        ${wxBlock}
      </button>`;
    }

    html += '</div>';
    $('#viewWeek').innerHTML = html;
  }

  /* ================= 渲染：年视图 ================= */
  let lastYearKey = '';
  function renderYear() {
    const y = state.cursor.getFullYear();

    // 只有换年时才播放入场动画
    const enter = String(y) !== lastYearKey;
    lastYearKey = String(y);

    let html = '<div class="year-grid' + (enter ? ' enter' : '') + '">';

    for (let m = 0; m < 12; m++) {
      const isCur = now.getFullYear() === y && now.getMonth() === m;
      const first = new Date(y, m, 1);
      const lead = (first.getDay() + 6) % 7;
      const days = new Date(y, m + 1, 0).getDate();

      let cells = '';
      for (let i = 0; i < lead; i++) cells += '<i class="mute">0</i>';
      for (let d = 1; d <= days; d++) {
        const hit = now.getFullYear() === y && now.getMonth() === m && now.getDate() === d;
        cells += `<i class="${hit ? 'now' : ''}">${d}</i>`;
      }

      html += `<button class="ym" style="--i:${(m % 4) + Math.floor(m / 4)}" data-month="${m}"><b class="${isCur ? 'cur' : ''}">${m + 1}月</b><span class="ym-days">${cells}</span></button>`;
    }

    html += '</div>';
    $('#viewYear').innerHTML = html;
  }

  /* ================= 渲染：底部 ================= */
  function renderFoot() {
    const lu = lunarOf(state.selected);
    const fest = lu.festival || lu.jieqi;
    $('#footLunar').innerHTML = `<b>${esc(lu.lunarText)}</b>`
      + `<span class="gz">${esc(lu.gzY)}年 · ${esc(lu.gzM)}月 · ${esc(lu.gzD)}日</span>`
      + (fest ? `<span class="fest">${esc(fest)}</span>` : '');

    if (weather.status === 'ok' || weather.byDate.size) {
      const w = wxOf(now);
      const time = weather.ts ? new Date(weather.ts).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) : '';
      const wxPart = w ? ` · ${wxText(w)} ${Math.round(w.max)}°` : '';
      $('#footLoc').textContent = `${weather.city || '当前位置'}${weather.fallbackLoc ? '（默认）' : ''}${wxPart} · ${time} 更新`;
    } else {
      $('#footLoc').textContent = weather.status === 'loading' ? '正在获取天气…' : '天气获取失败，点此重试';
    }
  }

  /* ================= 渲染：黄历面板 ================= */
  function almanacData(date) {
    const info = { yi: [], ji: [] };
    if (!LUNAR_OK) return info;
    try {
      const l = window.Lunar.fromDate(date);
      info.yi = (l.getDayYi() || []).slice(0, 9);
      info.ji = (l.getDayJi() || []).slice(0, 9);
    } catch (e) {
      console.warn('[calendar] 黄历数据异常', e);
    }
    return info;
  }

  const hhmm = (iso) => (typeof iso === 'string' && iso.length >= 16 ? iso.slice(11, 16) : '');
  // 秒级倒计时：X 小时 X 分 X 秒 / X 分 X 秒
  const fmtDurSec = (ms) => {
    const total = Math.max(0, Math.ceil(ms / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    return h ? `${h} 小时 ${m} 分 ${s} 秒` : `${m} 分 ${s} 秒`;
  };
  const uvText = (v) => {
    if (v == null) return '';
    const n = Math.round(v);
    const lv = n <= 2 ? '弱' : n <= 5 ? '中等' : n <= 7 ? '强' : n <= 10 ? '很强' : '极强';
    return `${n} · ${lv}`;
  };

  /* 日出日落弧线：同一条三次贝塞尔，(x, y) 都按 t∈[0,1] 求点 */
  const bez = (a, b, c, e, t) => {
    const u = 1 - t;
    return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * e;
  };
  const sunX = (t) => bez(10, 92, 208, 290, t).toFixed(1);
  const sunY = (t) => bez(64, -8, -8, 64, t).toFixed(1);
  const SUN_PATH = 'M10 64C92 -8 208 -8 290 64';
  // 八条光芒，位置固定，只算一次
  const SUN_RAYS = Array.from({ length: 8 }, (_, i) => {
    const a = (Math.PI * 2 * i) / 8;
    const r1 = 8.6;
    const r2 = 11.8;
    return `<line x1="${(Math.cos(a) * r1).toFixed(1)}" y1="${(Math.sin(a) * r1).toFixed(1)}" x2="${(Math.cos(a) * r2).toFixed(1)}" y2="${(Math.sin(a) * r2).toFixed(1)}" />`;
  }).join('');

  const SUN_ICON = `<circle class="sun-glow" r="13" />
            <g class="sun-rays">${SUN_RAYS}</g>
            <circle class="sun-dot" r="4.6" />`;
  const MOON_ICON = `<circle class="moon-glow" r="12.5" />
            <circle class="moon-dot" r="4.8" />
            <circle class="moon-crater" cx="-1.5" cy="1.3" r="1.1" />
            <circle class="moon-crater" cx="1.7" cy="-1.5" r="0.8" />`;

  /* 月出月落：本地算（简化月球位置算法，误差约 1 分钟量级） */
  const RAD = Math.PI / 180;
  const MOON_H0 = 0.133 * RAD; // 月亮视半径 + 大气折射

  function moonAlt(ms, lat, lon) {
    const S = Math.sin;
    const d = (ms - Date.UTC(2000, 0, 1, 12)) / 86400000;
    const L = 218.316 + 13.176396 * d;    // 平黄经
    const M = 134.963 + 13.064993 * d;    // 月球平近点角
    const F = 93.272 + 13.229350 * d;     // 升交点角距
    const D = 297.8502 + 12.190749 * d;   // 日月平距角
    const Ms = 357.5291 + 0.98560028 * d; // 太阳平近点角
    // 黄经/黄纬：主项 + 主要摄动项（月出月落误差约 ±1 分钟）
    const l = (L + 6.289 * S(M * RAD)
      + 1.274 * S((2 * D - M) * RAD) + 0.658 * S(2 * D * RAD) + 0.214 * S(2 * M * RAD)
      - 0.186 * S(Ms * RAD) - 0.114 * S(2 * F * RAD) - 0.059 * S((2 * D - 2 * M) * RAD)
      - 0.057 * S((2 * D - Ms - M) * RAD) + 0.053 * S((2 * D + M) * RAD)
      + 0.046 * S((2 * D - Ms) * RAD)) * RAD;
    const b = (5.128 * S(F * RAD) + 0.281 * S((M + F) * RAD) - 0.278 * S((F - M) * RAD)
      - 0.173 * S((F - 2 * D) * RAD) - 0.055 * S((2 * M - F) * RAD)
      - 0.046 * S((2 * M + F) * RAD) + 0.033 * S((F + 2 * D) * RAD)) * RAD;
    const e = 23.4397 * RAD;
    const ra = Math.atan2(Math.sin(l) * Math.cos(e) - Math.tan(b) * Math.sin(e), Math.cos(l));
    const dec = Math.asin(Math.sin(b) * Math.cos(e) + Math.cos(b) * Math.sin(e) * Math.sin(l));
    const H = (280.16 + 360.9856235 * d) * RAD + lon * RAD - ra;
    const phi = lat * RAD;
    return Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H));
  }

  let geoCache = null;
  function geo() {
    if (geoCache) return geoCache;
    const c = readJSON(LOC_KEY) || {};
    geoCache = { lat: Number(c.lat) || 31.2304, lon: Number(c.lon) || 121.4737 };
    return geoCache;
  }

  // 以前一天 0 点为起点扫 3 天，得到所有「月出→月落」区间（月落可能落到第二天）
  const moonCache = new Map();
  function moonWindows(day) {
    const key = ymd(day);
    if (moonCache.has(key)) return moonCache.get(key);
    const { lat, lon } = geo();
    const start = new Date(day.getFullYear(), day.getMonth(), day.getDate() - 1).getTime();
    const end = start + 3 * 86400000;
    const step = 5 * 60000;
    const ev = [];
    let prev = moonAlt(start, lat, lon) - MOON_H0;
    for (let t = start + step; t <= end; t += step) {
      const cur = moonAlt(t, lat, lon) - MOON_H0;
      if ((prev < 0) !== (cur < 0)) ev.push({ t: t - step + (step * prev) / (prev - cur), up: cur > 0 });
      prev = cur;
    }
    const wins = [];
    for (let i = 0; i < ev.length; i++) {
      if (!ev[i].up) continue;
      for (let j = i + 1; j < ev.length; j++) {
        if (!ev[j].up) { wins.push({ rise: ev[i].t, set: ev[j].t }); break; }
      }
    }
    moonCache.set(key, wins);
    return wins;
  }

  // up：此刻月亮已升起；before：今晚还没月出；after：已过本段月落
  function moonPhase(day) {
    const nowMs = Date.now();
    const wins = moonWindows(day);
    const cur = wins.find((w) => nowMs >= w.rise && nowMs <= w.set);
    if (cur) return Object.assign({}, cur, { state: 'up' });
    const next = wins.find((w) => w.rise > nowMs);
    if (next) return Object.assign({}, next, { state: 'before' });
    const last = wins[wins.length - 1];
    return last ? Object.assign({}, last, { state: 'after' }) : null;
  }

  // 跨天时带上「明天/昨天」前缀
  function hhmmAt(ms, day) {
    const t = new Date(ms);
    const base = new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
    const diff = Math.floor((new Date(ms).setHours(0, 0, 0, 0) - base) / 86400000);
    const tag = diff === 1 ? '明天 ' : diff === 2 ? '后天 ' : diff === -1 ? '昨天 ' : '';
    return tag + pad(t.getHours()) + ':' + pad(t.getMinutes());
  }

  // 某一天所属的「月出→月落」区间（取月出落在这天的那个）
  function moonOfDay(day) {
    const base = new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
    const wins = moonWindows(day);
    if (!wins.length) return null;
    const hit = wins.find((w) => w.rise >= base && w.rise < base + 86400000);
    if (hit) return hit;
    return wins.reduce((best, w) => (
      Math.abs(w.rise - base - 43200000) < Math.abs(best.rise - base - 43200000) ? w : best
    ), wins[0]);
  }

  /* 黄历面板下半部分：所选日期的天气 */
  function almWxBlock(d) {
    const w = wxOf(d);

    if (!w) {
      const tip = weather.status === 'loading'
        ? '正在获取天气…'
        : `暂无 ${d.getMonth() + 1}月${d.getDate()}日天气<small>天气预报覆盖未来 16 天</small>`;
      return `<section class="alm-wx empty"><div class="wx-empty">${tip}</div></section>`;
    }

    const cells = [];
    const push = (label, val) => { if (val) cells.push(`<div><span>${label}</span><b>${val}</b></div>`); };
    push('体感', w.feelMin != null && w.feelMax != null ? `${Math.round(w.feelMin)}° ~ ${Math.round(w.feelMax)}°` : '');
    push('降水概率', w.pop != null ? `${Math.round(w.pop)}%` : '');
    push('最大风速', w.wind != null ? `${Math.round(w.wind)} km/h` : '');
    push('紫外线', uvText(w.uv));

    const upd = weather.ts ? new Date(weather.ts) : null;

    return `
      <section class="alm-wx">
        <div class="wx-top">
          <em>${wxIcon(w)}</em>
          <div class="wx-t">
            <b>${Math.round(w.max)}°</b>
            <span>${esc(wxText(w) || '—')} · ${Math.round(w.min)}° ~ ${Math.round(w.max)}°</span>
          </div>
        </div>
        ${cells.length ? `<div class="wx-grid">${cells.join('')}</div>` : ''}
        ${sunCard(w, d)}
        <div class="wx-foot">
          <span>${esc(weather.city || '当前位置')}${weather.region && weather.region !== weather.city ? ' · ' + esc(weather.region) : ''}</span>
          <span>${upd ? pad(upd.getHours()) + ':' + pad(upd.getMinutes()) + ' 更新' : ''}</span>
        </div>
      </section>`;
  }

/* 日出日落 / 月升月落弧线卡（结构参考手机天气 App）
   * 白天画太阳，日落后换成月亮；只有「今天」才画进度弧、图标和倒计时 */
  let sunIntroDone = false;
  let introQueued = false;
  let lastWx = null;
  let lastDay = null;

  function sunCard(w, d) {
    const sr = w && w.sunrise ? Date.parse(w.sunrise) : NaN;
    const ss = w && w.sunset ? Date.parse(w.sunset) : NaN;
    if (!isFinite(sr) || !isFinite(ss) || ss <= sr) return '';

    lastWx = w;
    lastDay = d;

    const isToday = sameDay(d, now);
    const nowMs = Date.now();
    const mp = isToday && (nowMs < sr || nowMs >= ss) ? moonPhase(d) : null;
    const useMoon = Boolean(mp) && mp.state !== 'after'; // 月落之后到日出之间，两个都没有
    const mode = useMoon ? 'moon' : 'sun';

    const rise = useMoon ? mp.rise : sr;
    const set = useMoon ? mp.set : ss;
    const up = useMoon ? mp.state === 'up' : true;

    let live = '';
    let tip = '';
    let intro = false;

    if (isToday) {
      const preDawn = !useMoon && nowMs < sr; // 天没亮、月亮也落了
      // 只有月亮已经升起来（或白天）才画进度弧；月亮还没升就只给倒计时
      if (up && !preDawn) {
        const realF = Math.min(1, Math.max(0, (nowMs - rise) / (set - rise)));
        // 首屏先把图标放在弧线最低点，等页面就绪后再滑到当前时刻
        intro = !sunIntroDone;
        const f = intro ? 0 : realF;
        live = `<path class="arc-fg${useMoon ? ' moon' : ''}" d="${SUN_PATH}" pathLength="100" style="stroke-dasharray:${(f * 100).toFixed(1)} 100" />
          <g class="sun-pos" style="transform:translate(${sunX(f)}px,${sunY(f)}px)">
            ${useMoon ? MOON_ICON : SUN_ICON}
          </g>`;
      }
      if (preDawn) tip = `距日出 ${fmtDurSec(sr - nowMs)}`;
      else if (!up) tip = `距月出 ${fmtDurSec(rise - nowMs)}`;
      else {
        const left = set - nowMs;
        tip = left > 0 ? `距${useMoon ? '月落' : '日落'} ${fmtDurSec(left)}` : `已${useMoon ? '月落' : '日落'}`;
      }
    }

    const grad = useMoon
      ? `<linearGradient id="moonGrad" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stop-color="#7d93d9" />
              <stop offset="100%" stop-color="#cfdcff" />
            </linearGradient>`
      : `<linearGradient id="sunGrad" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stop-color="#f2bd3a" />
              <stop offset="100%" stop-color="#ffdf85" />
            </linearGradient>`;

    const foot = useMoon
      ? `<span>月出<b>${hhmmAt(rise, d)}</b></span><span>月落<b>${hhmmAt(set, d)}</b></span>`
      : `<span>日出<b>${hhmm(w.sunrise)}</b></span><span>日落<b>${hhmm(w.sunset)}</b></span>`;

    // 非今天：弧线照画，但不放太阳/月亮图标，月出月落并进标题行
    const md = isToday ? null : moonOfDay(d);
    if (md) tip = `月出 ${hhmmAt(md.rise, d)} · 月落 ${hhmmAt(md.set, d)}`;

    return `
      <div class="sun-card${intro ? ' intro' : ''}${useMoon ? ' night' : ''}${isToday ? '' : ' plain'}"
           data-sr="${sr}" data-ss="${ss}" data-a="${rise}" data-b="${set}"
           data-mode="${mode}" data-state="${useMoon ? mp.state : 'up'}">
        <div class="sun-head"><span>${useMoon ? '月升月落' : '日出日落'}</span>${tip ? `<span class="sun-dur">${tip}</span>` : ''}</div>
        <svg class="sun-arc" viewBox="0 0 300 72" aria-hidden="true">
          <defs>${grad}</defs>
          <path class="arc-bg" d="${SUN_PATH}" />${live}
        </svg>
        <div class="sun-foot">${foot}</div>
      </div>`;
  }

  /* 首屏 / 昼夜切换时的起步动画：把停在最低点的图标和进度弧一起滑到当前时刻 */
  function playSunIntro() {
    if (sunIntroDone || introQueued) return;
    if (!$('.sun-card.intro')) return; // 卡片还没渲染出来，等下一次 render 再排
    introQueued = true;

    const go = () => {
      introQueued = false;
      // 现场再取一次卡片：期间可能被重新渲染替换掉
      const card = $('.sun-card.intro');
      sunIntroDone = true;
      if (!card) return;
      const fg = card.querySelector('.arc-fg');
      const pos = card.querySelector('.sun-pos');
      if (!fg || !pos) { card.classList.remove('intro'); return; }

      const a = Number(card.dataset.a);
      const b = Number(card.dataset.b);
      const f = Math.min(1, Math.max(0, (Date.now() - a) / (b - a)));

      let guard = 0;
      const land = () => {
        clearTimeout(guard);
        fg.style.strokeDasharray = `${(f * 100).toFixed(2)} 100`;
        pos.style.transform = `translate(${sunX(f)}px,${sunY(f)}px)`;
        card.classList.remove('intro');
      };
      // 标签页在后台时 rAF 不跑，兜底 1.9 秒后直接落位，避免卡在起点
      guard = setTimeout(() => { if (card.classList.contains('intro')) land(); }, 1900);

      // 减少动效偏好：直接落位，不做补间
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) { land(); return; }

      // 手动补间（SVG 组的 transform 过渡在部分内核里不生效，用 rAF 最稳）
      const dur = 1400;
      const t0 = performance.now();
      const step = (t) => {
        const k = Math.min(1, (t - t0) / dur);
        const e = 1 - Math.pow(1 - k, 3); // easeOutCubic
        const ff = f * e;
        fg.style.strokeDasharray = `${(ff * 100).toFixed(2)} 100`;
        pos.style.transform = `translate(${sunX(ff)}px,${sunY(ff)}px)`;
        if (k < 1) requestAnimationFrame(step);
        else land();
      };
      requestAnimationFrame(() => requestAnimationFrame(step));
    };

    if (document.readyState === 'complete') requestAnimationFrame(go);
    else window.addEventListener('load', go, { once: true });
  }

  // 昼夜切换 / 月亮升起后整卡重建，并重播一次入场动画
  function rebuildSunCard() {
    const card = $('.sun-card');
    if (!card || !lastWx) return;
    sunIntroDone = false;
    introQueued = false;
    card.outerHTML = sunCard(lastWx, lastDay);
    playSunIntro();
  }

  /* 原地刷新今天这张卡：倒计时每秒走字，进度弧/图标位置每分钟才重算 */
  let arcMinute = -1;
  function updateSunLive() {
    if (!sameDay(state.selected, now)) return;
    const card = $('.sun-card[data-a]');
    if (!card) return;
    if (card.classList.contains('intro')) {
      if (!sunIntroDone) {
        // 标签页在后台时 rAF 可能完全不跑：2 秒后直接落位，别让卡片僵在起点
        if (!card.dataset.introAt) card.dataset.introAt = String(Date.now());
        if (Date.now() - Number(card.dataset.introAt) < 2000) return;
        sunIntroDone = true;
      }
      card.classList.remove('intro');
      arcMinute = -1; // 立刻把弧线和图标补到当前位置
    }

    const nowMs = Date.now();
    const sr = Number(card.dataset.sr);
    const ss = Number(card.dataset.ss);
    const mode = card.dataset.mode;

    // 1) 日落 / 月落 / 月出 / 日出这些节点上整卡换脸，并重播一次入场动画
    {
      const mp = moonPhase(state.selected);
      const want = nowMs >= sr && nowMs < ss ? 'sun' : (mp && mp.state !== 'after' ? 'moon' : 'sun');
      if (want !== mode) { rebuildSunCard(); return; }
      const st = card.dataset.state;
      if (mode === 'moon' && st === 'before' && mp && mp.state === 'up') { rebuildSunCard(); return; }
      // 天没亮时画的卡没有弧线，日出一到要补上太阳
      if (mode === 'sun' && nowMs >= sr && !card.querySelector('.arc-fg')) { rebuildSunCard(); return; }
    }

    const a = Number(card.dataset.a);
    const b = Number(card.dataset.b);
    const cardState = card.dataset.state;

    // 2) 倒计时文本：每秒更新（只是改一段文字，开销可以忽略）
    const tipEl = card.querySelector('.sun-dur');
    if (tipEl) {
      if (mode === 'moon' && cardState === 'before') tipEl.textContent = `距月出 ${fmtDurSec(a - nowMs)}`;
      else if (mode === 'sun' && nowMs < sr) tipEl.textContent = `距日出 ${fmtDurSec(sr - nowMs)}`;
      else if (b) {
        const left = b - nowMs;
        const label = mode === 'moon' ? '月落' : '日落';
        tipEl.textContent = left > 0 ? `距${label} ${fmtDurSec(left)}` : `已${label}`;
      }
    }

    // 3) 进度弧与图标位置：同一分钟内不重复计算
    const minuteKey = Math.floor(nowMs / 60000);
    if (minuteKey === arcMinute) return;
    arcMinute = minuteKey;

    const fg = card.querySelector('.arc-fg');
    const pos = card.querySelector('.sun-pos');
    if (!fg || !pos || !b) return; // 月亮还没升起的卡片没有进度弧

    const f = Math.min(1, Math.max(0, (nowMs - a) / (b - a)));
    fg.style.strokeDasharray = `${(f * 100).toFixed(2)} 100`;
    pos.style.transform = `translate(${sunX(f)}px,${sunY(f)}px)`;
  }

  function renderAlmanac() {
    const d = state.selected;
    const lu = lunarOf(d);
    const holi = holidayOf(d);
    const range = holidayRange(d);
    const data = almanacData(d);

    const tags = [];
    if (lu.festival) tags.push(`<span class="tag red">${esc(lu.festival)}</span>`);
    if (lu.jieqi) tags.push(`<span class="tag gold">${esc(lu.jieqi)}</span>`);
    const sj = shujiu(d);
    if (sj) tags.push(`<span class="tag gold">${sj}</span>`);
    if (holi && !holi.work) tags.push('<span class="tag red">法定假期</span>');
    if (holi && holi.work) tags.push('<span class="tag">调休上班</span>');

    let holiBlock = '';
    if (range) {
      const s = range.start;
      const e = range.end;
      holiBlock = `<div class="alm-holi">🎏 <b>${esc(range.name)}</b> ${s.getMonth() + 1}月${s.getDate()}日 – ${e.getMonth() + 1}月${e.getDate()}日，共放假 ${range.days} 天</div>`;
    } else if (holi && holi.work) {
      holiBlock = `<div class="alm-holi work">🔔 <b>${esc(holi.name)}</b> 调休，今天需上班</div>`;
    }

    const yi = data.yi.length ? data.yi.join(' ') : '—';
    const ji = data.ji.length ? data.ji.join(' ') : '—';

    $('#almanac').innerHTML = `
      <div class="alm-head">
        <div class="alm-day"><b>${d.getDate()}</b><span>${d.getMonth() + 1}月</span></div>
        <span class="alm-week">${weekdayCn(d)}${sameDay(d, now) ? ' · 今天' : ''}</span>
      </div>
      <div class="alm-lunar">${esc(lu.lunarText || '农历')}<small>${esc(lu.gzY)}年 · ${esc(lu.gzM)}月 · ${esc(lu.gzD)}日</small>${tags.length ? `<span class="alm-tags">${tags.join('')}</span>` : ''}</div>
      ${holiBlock}
      <div class="yiji">
        <div class="row yi"><span class="lab">宜</span><p>${esc(yi)}</p></div>
        <div class="row ji"><span class="lab">忌</span><p>${esc(ji)}</p></div>
      </div>
      ${almWxBlock(d)}
    `;

    // 黄历插进 DOM 后再排起步动画：这样无论走 render() 还是天气刷新，都能触发
    playSunIntro();
  }

  /* ================= 渲染总控 ================= */
  function renderView() {
    $('#viewMonth').classList.toggle('hidden', state.view !== 'month');
    $('#viewWeek').classList.toggle('hidden', state.view !== 'week');
    $('#viewYear').classList.toggle('hidden', state.view !== 'year');
    if (state.view === 'month') renderMonth();
    else if (state.view === 'week') renderWeek();
    else renderYear();
  }

  function render() {
    renderHeader();
    renderView();
    renderAlmanac();
    renderFoot();
  }

  /* ================= 交互 ================= */
  function selectDate(date) {
    state.selected = date;
    state.cursor = monthStart(date);
    render();
  }

  function shift(step) {
    if (state.view === 'year') {
      state.cursor = new Date(state.cursor.getFullYear() + step, state.cursor.getMonth(), 1);
    } else if (state.view === 'week') {
      const d = addDays(state.selected, step * 7);
      state.selected = d;
      state.cursor = monthStart(d);
    } else {
      const d = new Date(state.cursor.getFullYear(), state.cursor.getMonth() + step, 1);
      state.cursor = d;
      // 保持「日」尽量不变
      const day = state.selected.getDate();
      const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
      state.selected = new Date(d.getFullYear(), d.getMonth(), Math.min(day, last));
    }
    render();
  }

  function switchView(view) {
    state.view = view;
    document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
    if (view === 'week') state.cursor = monthStart(state.selected);
    render();
  }

  function goToday() {
    state.selected = todayDate();
    state.cursor = monthStart(state.selected);
    render();
  }

  // 点击日期
  document.addEventListener('click', (e) => {
    const dayBtn = e.target.closest('[data-date]');
    if (dayBtn) {
      selectDate(parseYmd(dayBtn.dataset.date));
      return;
    }
    const ymBtn = e.target.closest('.ym[data-month]');
    if (ymBtn) {
      state.cursor = new Date(state.cursor.getFullYear(), Number(ymBtn.dataset.month), 1);
      state.selected = new Date(state.cursor.getFullYear(), state.cursor.getMonth(), Math.min(state.selected.getDate(), new Date(state.cursor.getFullYear(), state.cursor.getMonth() + 1, 0).getDate()));
      switchView('month');
    }
  });

  $('#tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-view]');
    if (btn) switchView(btn.dataset.view);
  });

  $('#btnPrev').addEventListener('click', () => shift(-1));
  $('#btnNext').addEventListener('click', () => shift(1));
  $('#btnToday').addEventListener('click', goToday);
  $('#weatherChip').addEventListener('click', () => loadWeather(true));
  $('#btnRefresh').addEventListener('click', () => loadWeather(true));

  /* 主题切换：默认浅色，选择结果记在本地 */
  const THEME_KEY = 'calendar:theme:v1';
  function paintThemeBtn() {
    const sw = $('#themeSw');
    if (sw) sw.setAttribute('aria-checked', String(document.documentElement.dataset.theme === 'dark'));
  }
  function setTheme(dark) {
    const root = document.documentElement;
    if (dark) root.dataset.theme = 'dark';
    else delete root.dataset.theme;
    try { localStorage.setItem(THEME_KEY, dark ? 'dark' : 'light'); } catch (e) {}
    paintThemeBtn();
  }
  $('#themeSw').addEventListener('click', () => {
    const root = document.documentElement;
    root.classList.add('theme-anim');
    setTheme(root.dataset.theme !== 'dark');
    setTimeout(() => root.classList.remove('theme-anim'), 340);
  });
  paintThemeBtn();

  document.addEventListener('keydown', (e) => {
    const tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea') return;
    if (e.key === 'ArrowLeft') { e.preventDefault(); shift(-1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); shift(1); }
    else if (e.key.toLowerCase() === 't') goToday();
  });

  /* ================= 启动 ================= */
  // 节假日：先把当年及前后各一年拉下来，翻月/翻年时按需再补
  const bootYear = now.getFullYear();
  [bootYear - 1, bootYear, bootYear + 1].forEach((y) => ensureHolidayYear(y));

  // 选中今天时，每秒刷新黄历里的倒计时与太阳位置
  setInterval(updateSunLive, 1000);

  if (loadWeatherCache()) {
    // 有缓存先渲染，再后台刷新
    render();
    if (Date.now() - weather.ts > WX_TTL) loadWeather(false);
  } else {
    render();
    loadWeather(false);
  }
})();

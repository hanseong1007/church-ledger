/* 음력 → 양력 (한국천문연구원 기준 · 1930~2050년)
   성경통독 일정에서 음력 생일을 그 해의 양력 날짜로 보여 줄 때 씁니다.
   표는 자료가 늘지 않도록 한 줄 문자열입니다 — 해마다 설날 날짜 4자(월2+일2), 월 길이·윤달 5자(16진수). */
(function (global) {
  var FIRST = 1930;
  var NY =
    '013002170206012602140204012402110131021902080127' +
    '021502050126021302020122021001290217020601270214' +
    '020401240212013102190208012802150205012502130202' +
    '012202090130021702060127021502030123021101310218' +
    '020701280216020501250213020202200209012902180206' +
    '012702150204012302100131021902080128021602050124' +
    '021202010122020901290218020701260214020301230210' +
    '013102190208012802160205012502120201012202100129' +
    '021702070127021302030123021101310219020801280215' +
    '020401240212020101220210013002170206012602140202' +
    '0123';
  var MD =
    '0c6a60052700a570b95600ada006d407751007490fb13' +
    '00a930052b0d51b0096d00b6a09da400ba400b4904d4b' +
    '00a950eaab0052d00aad0baaa00db200da407ea100d4a' +
    '10d9500a96005560c57500ad5006d20875500ea500e4a' +
    '0664e00a9b0ead60056a00b590abb2007520072508b2b' +
    '00a4b109ab002ad0056b0d5a900da900d9208d9500d25' +
    '14e4d00a56002b60caed006d400da90aed200e9200d26' +
    '0652e00a57109b600b5a006d40a769007490069308a97' +
    '0052b00a5b04aae0036a0edd500ba400b490ad5300a95' +
    '0052d0752d00aad12baa005d200da50aeaa00d4a00a95' +
    '08a9d0055600ab504ad6006d20c76500ea500e4a0a656' +
    '00c9b0055a0656d00b6916f520075200b250db0b00a4b' +
    '004ab0a2bb0056d00b6904daa00d920eea500d2500a4d' +
    '0ba4d002b6005b5076d1';
  var LAST = FIRST + Math.floor(NY.length / 4) - 1;

  function info(year) {
    var i = Number(year) - FIRST;
    if (!(i >= 0) || i * 4 + 4 > NY.length) return null;
    var ny = NY.slice(i * 4, i * 4 + 4);
    var md = parseInt(MD.slice(i * 5, i * 5 + 5), 16);
    if (!ny || !isFinite(md)) return null;
    return { month: Number(ny.slice(0, 2)), day: Number(ny.slice(2, 4)),
             leap: (md >> 13) & 15, leapDay: (md >> 12) & 1, bits: md & 0xfff };
  }
  function leapMonth(year) { var i = info(year); return i ? i.leap : 0; }
  function monthLen(year, month) {
    var i = info(year);
    if (!i) return 0;
    return ((i.bits >> (Number(month) - 1)) & 1) ? 30 : 29;
  }
  /* 윤달의 길이는 따로 표시된다(bit12) */
  function leapLen(year) { var i = info(year); return i && i.leap ? (i.leapDay ? 30 : 29) : 0; }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  /* 음력 날짜 → 양력 'YYYY-MM-DD' (표에 없는 해이거나 없는 날짜면 '' 또는 그 달 마지막 날) */
  function toSolar(year, month, day) {
    var inf = info(year);
    if (!inf) return '';
    var m = Number(month), d = Number(day);
    if (!(m >= 1 && m <= 12) || !(d >= 1)) return '';
    var dt = new Date(Number(year), inf.month - 1, inf.day);
    for (var mm = 1; mm < m; mm++) dt.setDate(dt.getDate() + monthLen(year, mm));
    if (inf.leap && inf.leap < m) dt.setDate(dt.getDate() + leapLen(year));
    dt.setDate(dt.getDate() + Math.min(d, monthLen(year, m)) - 1);
    return dt.getFullYear() + '-' + pad(dt.getMonth() + 1) + '-' + pad(dt.getDate());
  }
  function label(month, day) {
    var m = Number(month), d = Number(day);
    if (!(m >= 1 && m <= 12) || !(d >= 1)) return '';
    return '음력 ' + m + '.' + d;
  }
  global.Lunar = { FIRST: FIRST, LAST: LAST, info: info, leapMonth: leapMonth, monthLen: monthLen, leapLen: leapLen,
                   toSolar: toSolar, label: label };
})(window);

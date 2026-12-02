/* 덕신교회 부서업무 — 주일 보고서 (교회학교 공식 2열 표) · 교사 직책 · 방문자
   ─────────────────────────────────────────────────────────────
   · 보고서 한 장: 왼쪽(예배 / 2부 순서 / 헌금현황 / 다음주활동) + 오른쪽(학생 및 교사 현황)
   · 이 주 월별계획안의 말씀·담당자·기도·행사를 자동으로 채우고, 손으로 고친 값은 덮어쓰지 않습니다.
   · 교사 직책은 부서별로 켜고 끕니다(부서 기록에 usePositions·positions·preacher).
   · 방문자(새친구)는 학생 등록 없이 그 주일만 이름을 남깁니다(자료 visitors).
*/
'use strict';

const DEFAULT_DEPT_POSITIONS = ['부장', '부감 / 회계', '서기', '방송실', '영상', '교육전도사'];

/* ---------------- 부서 설정: 직책 · 기본 설교자 ---------------- */
function deptUsePositions(deptId) {
  const d = deptById(deptId);
  return !!(d && d.usePositions);
}
function deptPositions(deptId) {
  const d = deptById(deptId);
  const list = (d && Array.isArray(d.positions)) ? d.positions : [];
  return list.map(x => String(x || '').trim()).filter(Boolean);
}
function deptPreacher(deptId) {
  const d = deptById(deptId);
  return (d && String(d.preacher || '').trim()) || '';
}
async function saveDeptField(deptId, patch) {
  const d = deptById(deptId);
  if (!d) return null;
  Object.assign(d, patch);
  touch(d);
  await Sync.save();
  return d;
}

/* ---------------- 교사 직책 (부서 · 사람마다 하나) ---------------- */
function staffRoleId(deptId, uid) { return 'sr-' + String(deptId || '') + '-' + String(uid || ''); }
function staffRoleRec(deptId, uid) {
  return (S.state.staffRoles || []).find(x => x && !x._del && x.id === staffRoleId(deptId, uid)) || null;
}
function staffRoleOf(deptId, uid) { const r = staffRoleRec(deptId, uid); return r ? String(r.position || '') : ''; }
function setStaffRole(deptId, uid, name, position) {
  S.state.staffRoles = S.state.staffRoles || [];
  const id = staffRoleId(deptId, uid);
  const pos = String(position || '').trim();
  let rec = S.state.staffRoles.find(x => x.id === id);
  if (!pos) {
    if (rec && !rec._del) { rec._del = true; rec.u = Date.now(); }
    return null;
  }
  if (!rec) { rec = { id: id, deptId: deptId, uid: uid, u: 0 }; S.state.staffRoles.push(rec); }
  rec.position = pos;
  rec.name = String(name || '');
  rec._del = false;
  touch(rec);
  return rec;
}
/* 그 직책을 맡은 교사 — '부장/회계'처럼 합쳐 쓴 직책도 같은 직책으로 봅니다 */
function positionsMatching(deptId, want) {
  const w = String(want || '').trim();
  let list = deptPositions(deptId);
  if (!list.length) {
    list = (S.state.staffRoles || []).filter(x => x && !x._del && canonDeptId(x.deptId) === canonDeptId(deptId))
      .map(x => String(x.position || '').trim()).filter(Boolean);
    list = list.filter((x, i) => list.indexOf(x) === i);
  }
  const exact = list.filter(p => p === w);
  if (exact.length) return exact;
  return list.filter(p => p.split(/[\/·,]/).map(s => s.trim()).indexOf(w) >= 0);
}
function positionHolders(deptId, position) {
  const d = canonDeptId(deptId);
  const pos = positionsMatching(d, position);
  return (S.state.staffRoles || []).filter(x => x && !x._del && canonDeptId(x.deptId) === d && pos.indexOf(String(x.position || '')) >= 0);
}
function positionNameOf(deptId, position) {
  const seen = {}, out = [];
  positionHolders(deptId, position).forEach(x => {
    const nm = String(x.name || '').trim() || (x.uid ? nameOfUid(x.uid) : '');
    if (!nm || seen[nm]) return;
    seen[nm] = 1; out.push(nm);
  });
  return out.join(', ');
}

/* ---------------- 방문자(새친구) — 학생 등록 없이 그 주일만 ---------------- */
function visitorRows(deptId, date) {
  return (S.state.visitors || [])
    .filter(v => v && !v._del && v.date === date && (!deptId || v.deptId === deptId))
    .sort((a, b) => String(a.at || 0).localeCompare(String(b.at || 0)));
}
function addVisitorRec(deptId, date, name) {
  const nm = String(name || '').trim();
  if (!nm) return null;
  S.state.visitors = S.state.visitors || [];
  const rec = {
    id: 'vs-' + Crypto.uid(), date: date, year: yearOfDate(date) || curYear(), deptId: deptId,
    name: nm, by: S.me ? S.me.uid : '', at: Date.now(), u: Date.now()
  };
  S.state.visitors.push(rec);
  return rec;
}
function delVisitorRec(id) {
  const v = (S.state.visitors || []).find(x => x.id === id);
  if (!v) return null;
  v._del = true; touch(v);
  return v;
}

/* ---------------- 보고서에 담을 이 주 / 다음 주 계획 ---------------- */
function reportPlanRow(deptId, date) {
  try { return planSnapshotFor(deptId, date); } catch (e) { return null; }
}
function reportNextDate(date) { return shiftDate(date, 7); }

/* ---------------- 헌금현황 (회계 수입 연계 + 손으로 고친 값) ---------------- */
const REPORT_FUND_KEYS = [
  ['main', '주정헌금'], ['tithe', '십일조'], ['thanks', '감사헌금'], ['mission', '선교헌금'], ['etc', '기타']
];
function reportFundsAuto(deptId, date) {
  const out = { main: 0, tithe: 0, thanks: 0, mission: 0, etc: 0 };
  ledgerOfWeek(deptId, date).filter(e => e.type === 'in').forEach(e => {
    const c = String(e.category || '').replace(/\s+/g, '');
    const amt = Number(e.amount) || 0;
    if (/십일조/.test(c)) out.tithe += amt;
    else if (/감사/.test(c)) out.thanks += amt;
    else if (/선교/.test(c)) out.mission += amt;
    else if (/주정|주일헌금|^헌금$|특별헌금/.test(c)) out.main += amt;
    else out.etc += amt;
  });
  return out;
}
/* 보고서에 넣을 헌금 값 — 손으로 고친 값이 있으면 그것을, 없으면 회계 수입을 씁니다 */
function reportFunds(rep) {
  const auto = reportFundsAuto(rep.deptId, rep.date);
  const saved = rep.funds || {};
  const out = {};
  let total = 0;
  REPORT_FUND_KEYS.forEach(x => {
    const v = (saved[x[0]] == null || saved[x[0]] === '') ? (auto[x[0]] || 0) : Number(saved[x[0]]) || 0;
    out[x[0]] = v; total += v;
  });
  out.total = total;
  return out;
}

/* ---------------- 반별 · 교사 · 학생 집계 ---------------- */
/* 반 담임 — 사람 명부(people)의 담임 반을 먼저 보고, 명부에 없는 이름만 반 기록에서 더합니다
   (교사·권한에서 담임을 바꾸면 반 기록의 옛 이름은 따라오지 않습니다) */
function teachersOfClass(c) {
  const out = [];
  const seen = {};
  const known = {};
  if (!c) return out;
  Object.keys(S.state.people || {}).forEach(uid => {
    const p = S.state.people[uid] || {};
    if (p.name) known[p.name] = 1;
    const bases = (p.roles || []).map(r => roleDef(r).base);
    if (!bases.some(b => ['teacher', 'edu', 'admin'].indexOf(b) >= 0)) return;
    if ((p.classes || []).indexOf(c.id) < 0) return;
    if (!p.name || seen[p.name]) return;
    seen[p.name] = 1;
    out.push({ uid: uid, name: p.name });
  });
  (c.teacherNames || []).forEach(n => {
    if (!n || seen[n] || known[n]) return;
    seen[n] = 1;
    out.push({ uid: '', name: n });
  });
  return out;
}
function classRosterRows(deptId, date) {
  const staff = staffOfDept(deptId);
  return classesOfDept(deptId).map(c => {
    const studs = studentsOfClass(c.id);
    let present = 0, absent = 0, none = 0;
    studs.forEach(s => {
      const a = attOf(date, s.id);
      if (!a) none++;
      else if (a.status === 'present') present++;
      else if (a.status === 'absent') absent++;
      else if (a.status === 'excused') present++;   /* 인정 결석은 출석으로 셉니다 */
      else none++;
    });
    const teachers = teachersOfClass(c);
    const marks = teachers.map(t => {
      const a = t.uid ? attOfStaff(date, t.uid) : null;
      if (a && a.status === 'present') return '○';
      if (a && a.status === 'absent') return '×';
      return '';
    });
    return {
      cls: c, name: c.name, teachers: teachers.map(t => t.name), teacherMarks: marks,
      teacherList: teachers.map((t, i) => ({ uid: t.uid, name: t.name, mark: marks[i] })),
      teacherPresent: marks.filter(m => m === '○').length, teacherTotal: teachers.length,
      enrolled: studs.length, present: present, absent: absent, none: none
    };
  });
}
function staffStats(deptId, date) {
  const staff = staffOfDept(deptId);
  let present = 0, absent = 0;
  staff.forEach(p => {
    const a = attOfStaff(date, p.uid);
    if (a && a.status === 'present') present++;
    else if (a && a.status === 'absent') absent++;
  });
  return { total: staff.length, present: present, absent: absent, list: staff };
}
function studentStats(deptId, date) {
  const st = deptCounts(deptId, date);
  return { total: st.enrolled, present: st.present, absent: st.absent, excused: st.excused, none: st.none };
}
/* 직책별 현황 — 직책 순서대로 */
function reportPositionRows(deptId, date) {
  const order = deptPositions(deptId);
  const rows = [];
  order.forEach(pos => {
    positionHolders(deptId, pos).forEach(h => {
      const a = attOfStaff(date, h.uid);
      rows.push({ position: pos, name: h.name, uid: h.uid, mark: a && a.status === 'present' ? '○' : (a && a.status === 'absent' ? '×' : '') });
    });
  });
  return rows;
}

/* ---------------- 보고서 한 장의 값 ---------------- */
function reportModel(rep) {
  const deptId = rep.deptId, date = rep.date;
  const dept = deptById(deptId) || { name: '부서' };
  const plan = rep.plan || reportPlanRow(deptId, date) || {};
  const nextPlan = reportPlanRow(deptId, reportNextDate(date)) || {};
  const w = rep.worship || {};
  const p2 = rep.part2 || {};
  const nx = rep.next || {};
  /* 옛 보고서 정리 — v5.0.8까지는 계획안 '말씀'(설교 제목)이 성경말씀 칸에 들어가 있었습니다.
     성경말씀 값이 계획안 말씀과 같고 제목 칸이 비어 있으면, 그 값을 제목으로 보여 주고 성경말씀은 빈 칸으로 둡니다.
     (저장하면 그대로 바로잡힙니다. 계획안에 성경본문이 있으면 손대지 않습니다.) */
  let scriptureVal = pickVal(w.scripture, rep.scripture, plan.scripture);
  const planScripture = pickVal(plan.scripture);
  if (scriptureVal && !planScripture && plan.word && scriptureVal === String(plan.word).trim() && !pickVal(w.sermon)) scriptureVal = '';
  const worship = {
    host: pickVal(w.host, plan.owner),
    hymn: pickVal(w.hymn, '다함께'),
    prayer: pickVal(w.prayer, plan.prayer),
    scripture: scriptureVal,
    preacher: pickVal(w.preacher, deptPreacher(deptId)),
    sermon: pickVal(w.sermon, plan.word),
    lords: pickVal(w.lords, '다함께')
  };
  const part2 = {
    lesson: pickVal(p2.lesson, rep.lesson, plan.word),
    activity: pickVal(p2.activity, plan.event)
  };
  const next = {
    lesson: pickVal(nx.lesson, nextPlan.word),
    activity: pickVal(nx.activity, nextPlan.event)
  };
  const d = parseYmd(date);
  return {
    dept: dept, deptName: String(dept.name || '부서'), date: date,
    title: '덕신교회 교회학교 ' + String(dept.name || '부서') + ' 주일 보고서',
    dateText: d.getFullYear() + '년 ' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일',
    worship: worship, part2: part2, next: next,
    funds: reportFunds(rep),
    plan: plan, nextPlan: nextPlan,
    classes: classRosterRows(deptId, date),
    positions: deptUsePositions(deptId) ? reportPositionRows(deptId, date) : [],
    staff: staffStats(deptId, date),
    students: studentStats(deptId, date),
    newcomers: reportNewcomerRows(deptId, date),
    absent: absentRowsOf(deptId, date),
    parents: (rep.parents || []).filter(Boolean),
    secretary: positionNameOf(deptId, '서기'),
    chief: positionNameOf(deptId, '부장')
  };
}
function pickVal() {
  for (let i = 0; i < arguments.length; i++) {
    const v = arguments[i];
    if (v != null && String(v).trim() !== '') return String(v);
  }
  return '';
}
/* 새친구 = 신입 표시된 학생 + 그 주일 방문자 */
function reportNewcomerRows(deptId, date) {
  const out = newcomerRowsOf(deptId, date).map(x => ({ name: x.name, cls: x.cls, kind: '신입' }));
  visitorRows(deptId, date).forEach(v => out.push({ name: v.name, cls: '방문', kind: '방문' }));
  return out;
}

/* 새 보고서 — 이 주 계획안 값을 담아 둡니다(빈 칸만)
   성경말씀 ← 성경본문 / 설교 제목 ← 말씀 / 2부 공과공부 ← 말씀 */
function fillReportFromPlan(rep) {
  if (!rep) return false;
  const plan = reportPlanRow(rep.deptId, rep.date);
  const nextPlan = reportPlanRow(rep.deptId, reportNextDate(rep.date));
  rep.worship = rep.worship || {};
  rep.part2 = rep.part2 || {};
  rep.next = rep.next || {};
  rep.plan = plan || rep.plan || null;
  if (plan) {
    if (!rep.worship.host && plan.owner) rep.worship.host = plan.owner;
    if (!rep.worship.prayer && plan.prayer) rep.worship.prayer = plan.prayer;
    if (!rep.worship.scripture && plan.scripture) rep.worship.scripture = plan.scripture;
    if (!rep.worship.sermon && plan.word) rep.worship.sermon = plan.word;
    if (!rep.part2.lesson && plan.word) rep.part2.lesson = plan.word;
    if (!rep.part2.activity && plan.event) rep.part2.activity = plan.event;
  }
  if (nextPlan) {
    if (!rep.next.lesson && nextPlan.word) rep.next.lesson = nextPlan.word;
    if (!rep.next.activity && nextPlan.event) rep.next.activity = nextPlan.event;
  }
  if (!rep.worship.hymn) rep.worship.hymn = '다함께';
  if (!rep.worship.lords) rep.worship.lords = '다함께';
  if (!rep.worship.preacher) rep.worship.preacher = deptPreacher(rep.deptId);
  if (rep.worship.scripture && !rep.scripture) rep.scripture = rep.worship.scripture;
  if (rep.part2.lesson && !rep.lesson) rep.lesson = rep.part2.lesson;
  touch(rep);
  return !!plan;
}

/* ---------------- 함께 예배하신 부모님 칩 ---------------- */
/* 아동에 적어 둔 부모님(보호자) 이름 — 직접 적은 이름 + 연결된 학부모 계정 이름 */
function parentNamesOf(s) {
  const out = [];
  const push = n => {
    const v = String(n == null ? '' : n).trim();
    if (v && out.indexOf(v) < 0) out.push(v);
  };
  String(s.guardianName || '').split(/[,，、]/).forEach(push);
  try { guardianIdsOf(s).forEach(u => push(nameOfUid(u))); } catch (e) { }
  return out;
}
function parentChipItems(deptId) {
  const out = [];
  const seen = {};
  classesOfDept(deptId).forEach(c => {
    sortStudentsByAgeThenName(studentsOfClass(c.id)).forEach(s => {
      const names = parentNamesOf(s);
      const named = names.length > 0;
      if (!named) names.push(String(s.name || '') + ' 부모님');
      names.forEach(nm => {
        /* 같은 부모님이 형제·자매로 두 번 나오지 않도록 이름으로 묶고, 아이 이름만 더합니다 */
        if (seen[nm]) {
          const it = seen[nm];
          if (s.name && it.kids.indexOf(s.name) < 0) it.kids.push(s.name);
          return;
        }
        const it = { label: nm, student: s.name, kids: s.name ? [s.name] : [], cls: c.name, named: named, sid: s.id };
        seen[nm] = it; out.push(it);
      });
    });
  });
  out.forEach(it => { it.student = it.kids.join(' · '); });
  return out;
}
function parentsChipsHtml(rep, editable) {
  const items = parentChipItems(rep.deptId);
  const chosen = (rep.parents || []);
  const rid = esc(rep.id || '');
  const mayName = can('member.manage');
  let h = '<div class="rf-parents">';
  if (editable) {
    h += '<div class="pchips">';
    items.forEach(it => {
      const on = chosen.indexOf(it.label) >= 0;
      const chip = '<button type="button" class="chip ' + (on ? 'coral' : 'gray') + '" data-act="rep-parent-toggle" data-id="' + rid +
        '" data-v="' + esc(it.label) + '" title="' + esc(it.student + ' · ' + it.cls) + '">' + esc(it.label) + '</button>';
      /* 부모님 이름이 비어 있는 아동은 이름을 바로 적을 수 있게 합니다 */
      if (!it.named && mayName) {
        h += '<span class="pchip-edit">' + chip + '<button type="button" class="pchip-pen" data-act="rep-parent-name" data-id="' + rid +
          '" data-sid="' + esc(it.sid) + '" title="' + esc(it.student + ' 부모님 이름 넣기') + '">✎</button></span>';
      } else h += chip;
    });
    h += '</div>';
    h += '<div class="row pf-new" style="gap:6px;margin-top:7px"><input id="rpParentNew" placeholder="방문 부모님 이름" style="flex:1;min-width:0"><button type="button" class="btn sm" data-act="rep-parent-add" data-id="' + rid + '">＋ 추가</button></div>';
    h += '<div class="hint" style="margin:4px 0 0">위 칩을 눌러 고르거나 이름을 적어 주세요 · 여러 명은 쉼표(,)</div>';
  }
  if (chosen.length) h += '<div class="rf-parent-list">' + chosen.map(n => '<span class="rf-parent-tag">' + esc(n) + (editable ? ' <button type="button" data-act="rep-parent-toggle" data-id="' + rid + '" data-v="' + esc(n) + '" class="rf-x">✕</button>' : '') + '</span>').join('') + '</div>';
  else h += '<div class="rf-empty">' + (editable ? '위 칩을 눌러 고르거나 이름을 적어 주세요' : '없음') + '</div>';
  h += '</div>';
  return h;
}

/* 교사 출석 ○ — 보고서에서 바로 누르면 ○ → × → 빈칸 으로 돌아갑니다 */
function staffMarkCell(list, rep, editable) {
  const canTap = editable && can('attendance.check');
  return (list || []).map(t => {
    if (!t.uid) return esc(t.mark || '');
    if (!canTap) return esc(t.mark || '&nbsp;');
    return '<button type="button" class="att-dot' + (t.mark === '○' ? ' on' : (t.mark === '×' ? ' off' : '')) +
      '" data-act="rep-staff-att" data-uid="' + esc(t.uid) + '" data-dept="' + esc(rep.deptId) + '" data-date="' + esc(rep.date) +
      '" data-cur="' + (t.mark === '○' ? 'present' : (t.mark === '×' ? 'absent' : '')) + '" title="' + esc(t.name) + ' 교사 출석 (누를 때마다 출 → 결 → 빈칸)">' +
      esc(t.mark || '·') + '</button>';
  }).join(' ');
}

/* ---------------- 화면·인쇄 공용 표 ---------------- */
function rfInput(id, value, editable, opt) {
  const o = opt || {};
  if (!editable) return '<span class="rf-val">' + (value ? esc(value) : '&nbsp;') + '</span>';
  return '<input class="rf-inp' + (o.num ? ' num' : '') + '" id="' + esc(id) + '" value="' + esc(value || '') + '"' +
    (o.num ? ' type="text" inputmode="numeric"' : '') + (o.ph ? ' placeholder="' + esc(o.ph) + '"' : '') + '>';
}
function rfBox(id, value, rows, editable, ph) {
  if (!editable) return '<div class="rf-box">' + (value ? esc(value) : '&nbsp;') + '</div>';
  return '<textarea class="rf-inp rf-area" id="' + esc(id) + '" rows="' + (rows || 2) + '"' + (ph ? ' placeholder="' + esc(ph) + '"' : '') + '>' + esc(value || '') + '</textarea>';
}
function reportFormTable(rep, editable) {
  const m = reportModel(rep);
  const one = function (label, id, val, opt) {
    return '<tr><th>' + esc(label) + '</th><td colspan="2">' + rfInput(id, val, editable, opt) + '</td></tr>';
  };
  let L = '<table class="rf-in">';
  L += '<tr><th rowspan="7" class="rf-v">예 배</th><th>사 회</th><td>' + rfInput('rpW_host', m.worship.host, editable, { ph: '사회자' }) + '</td></tr>';
  L += '<tr><th>찬 송</th><td>' + rfInput('rpW_hymn', m.worship.hymn, editable) + '</td></tr>';
  L += '<tr><th>기 도</th><td>' + rfInput('rpW_prayer', m.worship.prayer, editable, { ph: '기도 맡은 사람' }) + '</td></tr>';
  L += '<tr><th>성경말씀</th><td>' + rfInput('rpW_scripture', m.worship.scripture, editable, { ph: '예: 창세기 1:1' }) + '</td></tr>';
  L += '<tr><th>설 교</th><td>' + rfInput('rpW_preacher', m.worship.preacher, editable, { ph: '설교자' }) + '</td></tr>';
  L += '<tr><th>제 목</th><td>' + rfInput('rpW_sermon', m.worship.sermon, editable, { ph: '설교 제목' }) + '</td></tr>';
  L += '<tr><th>주기도문</th><td>' + rfInput('rpW_lords', m.worship.lords, editable) + '</td></tr>';
  L += '</table>';

  L += '<table class="rf-in">';
  L += '<tr><th rowspan="2" class="rf-v">2부 순서</th><th>공과공부 내용</th><td>' + rfBox('rpP_lesson', m.part2.lesson, 2, editable, '예: 3과 하나님이 만드신 세상') + '</td></tr>';
  L += '<tr><th>특별활동 내용</th><td>' + rfBox('rpP_activity', m.part2.activity, 2, editable, '예: 특별 - 복음십자수') + '</td></tr>';
  L += '</table>';

  L += '<table class="rf-in">';
  REPORT_FUND_KEYS.forEach((x, i) => {
    L += '<tr>' + (i === 0 ? '<th rowspan="6" class="rf-v">헌금현황</th>' : '') + '<th>' + esc(x[1]) + '</th><td class="num">' + rfInput('rpF_' + x[0], m.funds[x[0]] ? money(m.funds[x[0]]) : '', editable, { num: true }) + '</td></tr>';
  });
  L += '<tr><th>합 계</th><td class="num rf-total"><b id="rpFTotal">' + money(m.funds.total) + '</b> 원</td></tr>';
  L += '</table>';

  L += '<table class="rf-in">';
  L += '<tr><th rowspan="2" class="rf-v">다음주<br>활동</th><th>공과공부 내용</th><td>' + rfBox('rpN_lesson', m.next.lesson, 2, editable) + '</td></tr>';
  L += '<tr><th>특별활동 내용</th><td>' + rfBox('rpN_activity', m.next.activity, 2, editable) + '</td></tr>';
  L += '</table>';

  /* 오른쪽 — 학생 및 교사 현황 */
  let R = '<div class="rf-side-title">학생 및 교사 현황</div>';
  R += '<table class="rf-in rf-cls">';
  R += '<tr><th>반 별</th><th>교사명</th><th>출석</th><th>재적</th><th>출석</th><th>결석</th></tr>';
  if (!m.classes.length) R += '<tr><td colspan="6" class="rf-empty">반이 없습니다</td></tr>';
  m.classes.forEach(c => {
    R += '<tr><td>' + esc(c.name) + '</td><td>' + esc(c.teachers.join(', ') || '-') + '</td><td class="ctr">' +
      staffMarkCell(c.teacherList, rep, editable) + '</td><td class="ctr">' + c.enrolled +
      '</td><td class="ctr">' + c.present + '</td><td class="ctr">' + c.absent + '</td></tr>';
  });
  R += '</table>';

  if (deptUsePositions(rep.deptId)) {
    R += '<table class="rf-in rf-pos">';
    R += '<tr><th>직 책</th><th>교사명</th><th>출석</th></tr>';
    if (!m.positions.length) R += '<tr><td colspan="3" class="rf-empty">직책을 지정하면 여기에 나옵니다</td></tr>';
    m.positions.forEach(p => {
      R += '<tr><td>' + esc(p.position) + '</td><td>' + esc(p.name) + '</td><td class="ctr">' + staffMarkCell([p], rep, editable) + '</td></tr>';
    });
    R += '</table>';
  }

  R += '<table class="rf-in rf-tot">';
  R += '<tr><th></th><th>교 사</th><th>학 생</th></tr>';
  R += '<tr><td class="rf-lbl">총 원</td><td class="ctr">' + m.staff.total + '</td><td class="ctr">' + m.students.total + '</td></tr>';
  R += '<tr><td class="rf-lbl">출 석</td><td class="ctr">' + m.staff.present + '</td><td class="ctr">' + m.students.present + '</td></tr>';
  R += '<tr><td class="rf-lbl">결 석</td><td class="ctr">' + m.staff.absent + '</td><td class="ctr">' + m.students.absent + '</td></tr>';
  R += '</table>';

  R += '<table class="rf-in rf-list"><tr><th>새 친 구<br>(방문자)</th><td>' +
    (m.newcomers.length ? m.newcomers.map(x => esc(x.name) + (x.kind === '방문' ? ' (방문)' : '')).join(', ') : '<span class="rf-empty">없음</span>') + '</td></tr>';
  R += '<tr><th>결 석</th><td>' + (m.absent.length ? m.absent.map(x => esc(x.name) + (x.reason ? ' (' + esc(x.reason) + ')' : '')).join(', ') : '<span class="rf-empty">없음</span>') + '</td></tr>';
  R += '<tr><th>함께<br>예배하신<br>부모님</th><td>' + parentsChipsHtml(rep, editable) + '</td></tr>';
  R += '</table>';

  let h = '<div class="rf-wrap"><table class="rf-outer"><tr><td class="rf-col-l">' + L + '</td><td class="rf-col-r">' + R + '</td></tr>';
  h += '<tr><td colspan="2" class="rf-foot">위와 같이 교회학교 ' + esc(m.deptName) + ' 주일 보고서를 드립니다.</td></tr>';
  h += '<tr><td colspan="2" class="rf-foot">덕신교회 교회학교 ' + esc(m.deptName) + ' &nbsp;&nbsp; 서기 : ' + (m.secretary ? esc(m.secretary) + ' ' : '') + '(인) &nbsp;&nbsp; 부장 : ' + (m.chief ? esc(m.chief) + ' ' : '') + '(인)</td></tr>';
  h += '<tr><td colspan="2" class="rf-foot strong">대한예수교장로회 덕신교회 교회학교장 귀하</td></tr>';
  h += '</table></div>';
  return h;
}

/* 화면용 머리 (제목·날짜) */
function reportFormHeadHtml(rep) {
  const m = reportModel(rep);
  return '<div class="rf-head"><div class="rf-title">' + esc(m.title) + '</div><div class="rf-date">' + esc(m.dateText) + '</div></div>';
}

/* ---------------- 인쇄 (A4 세로 한 장) ---------------- */
function reportFormPrintHtml(rep) {
  const m = reportModel(rep);
  const css = '@page{size:A4 portrait;margin:12mm}' +
    'body{font-family:"Malgun Gothic","Apple SD Gothic Neo",sans-serif;color:#111;margin:0;padding:6px}' +
    '.rf-title{font-size:20px;font-weight:800;text-align:center;letter-spacing:1px;margin:2px 0 8px}' +
    '.rf-date{font-size:13px;text-align:left;margin:0 2px 8px;font-weight:700}' +
    '.rf-wrap{width:100%}' +
    '.rf-outer{width:100%;border-collapse:collapse;table-layout:fixed}' +
    '.rf-outer td{border:1.4px solid #222;vertical-align:top;padding:0}' +
    '.rf-col-l{width:47%}.rf-col-r{width:53%}' +
    'table.rf-in{width:100%;border-collapse:collapse;table-layout:fixed}' +
    'table.rf-in th,table.rf-in td{border:1px solid #333;padding:4px 6px;font-size:11.5px;line-height:1.35;vertical-align:middle;word-break:keep-all}' +
    'table.rf-in th{background:#f4f1ec;font-weight:800;text-align:center;font-size:11px}' +
    'table.rf-in th.rf-v{width:16%;writing-mode:vertical-rl;text-orientation:upright;letter-spacing:3px;white-space:nowrap}' +
    'table.rf-in td.ctr{text-align:center}' +
    'table.rf-in td.num{text-align:right}' +
    'table.rf-cls th{font-size:10.5px;padding:3px 2px}' +
    'table.rf-cls td{font-size:11px;padding:4px 4px}' +
    'table.rf-pos th,table.rf-tot th{font-size:10.5px;padding:3px 2px}' +
    'table.rf-tot td.rf-lbl{text-align:center;font-weight:800;background:#f9f7f3}' +
    'table.rf-list th{width:26%;font-size:10.5px}' +
    'table.rf-list td{font-size:11px;line-height:1.5}' +
    '.rf-side-title{text-align:center;font-weight:800;font-size:11.5px;padding:3px 0;border-bottom:1px solid #333;background:#f4f1ec}' +
    '.rf-foot{font-size:12px;text-align:center;padding:8px 6px !important;font-weight:700}' +
    '.rf-foot.strong{font-size:13px}' +
    '.rf-parent-tag{display:inline-block;margin:1px 4px 1px 0;padding:1px 5px;border:1px solid #bbb;border-radius:4px;font-size:10.5px}' +
    '.rf-x{display:none}' +
    '.rf-empty{color:#999}' +
    '.rf-box{white-space:pre-wrap;min-height:16px}';
  return '<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>' + esc(m.title + ' ' + m.dateText) + '</title>' +
    '<style>' + css + '</style></head><body>' +
    '<div class="rf-title">' + esc(m.title) + '</div>' +
    '<div class="rf-date">' + esc(m.dateText) + '</div>' +
    reportFormTablePrintOnly(rep) +
    '<div style="font-size:9px;color:#999;text-align:center;margin-top:8px">덕신교회 부서업무 · 인쇄 ' + esc(new Date().toLocaleString('ko-KR')) + '</div>' +
    '</body></html>';
}
/* 인쇄본에서는 입력칸 대신 글자만 — reportFormTable 과 같은 표를 읽기 전용으로 그립니다 */
function reportFormTablePrintOnly(rep) {
  return reportFormTable(rep, false);
}

/* 헌금 칸을 고치면 합계를 바로 다시 계산합니다 */
document.addEventListener('input', function (ev) {
  const t = ev.target;
  if (!t || !t.id || !/^rpF_(main|tithe|thanks|mission|etc)$/.test(t.id)) return;
  let sum = 0;
  ['main', 'tithe', 'thanks', 'mission', 'etc'].forEach(k => {
    const el = document.getElementById('rpF_' + k);
    sum += Number(String((el || {}).value || '').replace(/[^0-9]/g, '')) || 0;
  });
  const tot = document.getElementById('rpFTotal');
  if (tot) tot.textContent = money(sum);
});

/* 부모님 이름·방문자 이름은 Enter 로도 넣습니다 */
document.addEventListener('keydown', function (ev) {
  const t = ev.target;
  if (!t || !t.id || ev.key !== 'Enter') return;
  if (t.id === 'rpParentNew') {
    ev.preventDefault();
    const b = document.querySelector('[data-act="rep-parent-add"]');
    if (b) b.click();
  } else if (t.id === 'vsName') {
    ev.preventDefault();
    const b = document.querySelector('[data-act="visitor-add"]');
    if (b) b.click();
  }
});

/* 관리자가 계정을 만들거나 고치면 사람 명부(people)도 바로 맞춥니다
   → 교사 현황·담임 이름·직책 지정에 그 교사가 곧바로 나옵니다. */
function rememberPerson(uid, name, id, roles, depts, classes) {
  if (!uid) return;
  S.state.people = S.state.people || {};
  S.state.people[uid] = {
    name: String(name || '').trim(), id: String(id || ''),
    roles: (roles || []).slice(), depts: (depts || []).map(canonDeptId), classes: (classes || []).slice()
  };
}

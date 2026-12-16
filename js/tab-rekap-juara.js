// Tab 5: klasemen, Live Score, Cue Card MC, ekspor rekap, dan PDF rincian tim.
(function (global) {
  'use strict';

  const state = { panel: null, ctx: null, jenjang: '', message: '' };
  const JENJANG = (global.RekapConfig && global.RekapConfig.JENJANG_LIST) ||
    ['SD/MI', 'SMP/MTs', 'SMA/SMK/MA', 'Purna/Umum'];

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function rowsOf(ctx, name) {
    const tab = ctx && ctx.state && ctx.state.tabs ? ctx.state.tabs[name] : null;
    return tab && Array.isArray(tab.rows) ? tab.rows : [];
  }

  function gradeKey(value) {
    return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]/gi, '');
  }

  function safeTeamNo(value) {
    return String(value || '').trim().replace(/\s+/g, '_').replace(/[:\\/?*\[\]]/g, '-');
  }

  function teamTabName(grade, no) {
    return 'TIM_' + gradeKey(grade) + '_' + safeTeamNo(no);
  }

  function number(value) {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    const text = String(value == null ? '' : value).trim();
    if (!text) return null;
    const parsed = Number(text.replace(/\s/g, '').replace(/\.(?=\d{3}(?:\D|$))/g, '').replace(',', '.'));
    return Number.isFinite(parsed) ? parsed : null;
  }

  function format(value) {
    const parsed = Number(value);
    return Number.isFinite(parsed)
      ? new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(parsed)
      : '—';
  }

  function parseJsonArray(value, label) {
    if (!value) return [];
    let parsed;
    try { parsed = JSON.parse(String(value)); } catch (error) {
      throw new Error(label + ' tidak dapat dibaca: ' + (error.message || 'JSON tidak valid.'));
    }
    if (!Array.isArray(parsed)) throw new Error(label + ' harus berbentuk daftar.');
    return parsed;
  }

  function readModel(ctx, grade) {
    const participantTab = (ctx.state && ctx.state.tabs && ctx.state.tabs.Peserta) || {};
    const participantHeaders = (participantTab.headers || []).map(function (header) {
      return String(header || '').trim().toLowerCase();
    });
    const schoolIndex = participantHeaders.indexOf('asal_sekolah');
    const statusIndex = participantHeaders.indexOf('status');
    const reguIndex = participantHeaders.indexOf('regu');
    const participants = rowsOf(ctx, 'Peserta').filter(function (row) {
      return String(row[0] || '').trim() && String(row[1] || '').trim() === grade;
    }).map(function (row) {
      const school = String(row[schoolIndex >= 0 ? schoolIndex : 3] || '').trim();
      const regu = String(row[reguIndex >= 0 ? reguIndex : 7] || '').trim();
      const displayIndex = participantHeaders.indexOf('nama_tampil');
      const displayName = displayIndex >= 0
        ? String(row[displayIndex] || '').trim()
        : school + (regu ? ' (' + regu + ')' : '');
      return {
        no: String(row[0]).trim(),
        grade: grade,
        team: String(row[2] || '').trim(),
        school: displayName || school,
        regu: regu,
        coach: String(row[4] || '').trim(),
        whatsapp: String(row[5] || '').trim(),
        participantStatus: String(row[statusIndex >= 0 ? statusIndex : 6] || '').trim()
      };
    }).sort(function (a, b) {
      return new Intl.Collator('id', { numeric: true, sensitivity: 'base' }).compare(a.no, b.no);
    });
    const aspects = rowsOf(ctx, 'Aspek_Penilaian').filter(function (row) {
      return String(row[0] || '').trim() && String(row[3] || '').trim() === grade;
    }).map(function (row) {
      return { code: String(row[0]).trim(), name: String(row[1] || row[0]).trim(),
        order: Number(row[4]) || 0 };
    }).sort(function (a, b) { return a.order - b.order; });
    const rubric = rowsOf(ctx, 'Rubrik_Aba_Aba').filter(function (row) {
      return String(row[0] || '').trim() && String(row[3] || '').trim() === grade;
    }).map(function (row) {
      return { code: String(row[0]).trim(), name: String(row[1] || row[0]).trim(),
        category: String(row[2] || '').trim(), aspectCode: String(row[4] || '').trim(),
        maxScore: Number(row[5]) || 0, order: Number(row[6]) || 0 };
    }).sort(function (a, b) { return a.order - b.order; });
    const awardRows = rowsOf(ctx, 'Kejuaraan').filter(function (row) {
      return String(row[0] || '').trim() && String(row[2] || '').trim() === grade;
    });
    const awards = awardRows.map(function (row, index) {
      return {
        code: String(row[0] || '').trim(), name: String(row[1] || row[0]).trim(),
        winners: Math.max(1, Math.floor(Number(row[4]) || 1)),
        mcOrder: Math.max(1, Math.floor(Number(row[5]) || index + 1)),
        mappings: parseJsonArray(row[6], 'Pemetaan gelar ' + (row[1] || row[0])),
        penalty: String(row[7] || 'TANPA_POTONGAN').toUpperCase(),
        tieBreakers: parseJsonArray(row[8], 'Prioritas Tie-Breaker ' + (row[1] || row[0])),
        manualInput: String(row[0] || '').trim().toUpperCase() === 'JUARA-FAVORIT',
        manualScores: row[9] ? JSON.parse(String(row[9])) : {}
      };
    }).sort(function (a, b) { return a.mcOrder - b.mcOrder; });
    const finalTieBreakRule = String((ctx.state && ctx.state.overview &&
      ctx.state.overview.Aturan_Seri_Akhir) || (awardRows[0] && awardRows[0][10]) ||
      'NO_TAMPIL_TERKECIL').trim().toUpperCase();
    const activeJudges = rowsOf(ctx, 'Daftar_Juri').map(function (row, index) {
      const taskGrades = String(row[4] || '').split(',').map(function (item) { return item.trim(); });
      const slot = Number(String(row[0] || '').replace(/\D/g, '')) || index + 1;
      if (taskGrades.indexOf(grade) === -1 || /non/i.test(String(row[6] || ''))) return null;
      return { slot: slot, name: String(row[1] || ('Juri ' + slot)).trim() };
    }).filter(Boolean);
    const timers = rowsOf(ctx, 'Timer_Lapangan').filter(function (row) {
      return String(row[2] || '').trim() === grade;
    });
    const timerHeaders = (ctx.state.tabs.Timer_Lapangan || {}).headers || [];
    const rankCapIndex = timerHeaders.indexOf('Batas_Nilai_Peringkat');
    const generalCapIndex = timerHeaders.indexOf('Batas_Nilai_Umum');
    const timerByTeam = Object.create(null);
    timers.forEach(function (row) { timerByTeam[String(row[0] || '').trim()] = row; });
    const scoreRows = [];
    const teamScores = Object.create(null);
    const judgeSlots = Object.create(null);
    activeJudges.forEach(function (judge) { judgeSlots[judge.slot] = true; });
    participants.forEach(function (team) {
      const tab = ctx.state.tabs[teamTabName(grade, team.no)] || { headers: [], rows: [] };
      const headers = tab.headers || [];
      const codeIndex = headers.indexOf('Kode_Aba');
      rubric.forEach(function (item) {
        const row = (tab.rows || []).find(function (entry) {
          if (codeIndex >= 0 && String(entry[codeIndex] || '').trim()) {
            return String(entry[codeIndex]).trim() === item.code;
          }
          return String(entry[0] || '').trim() === item.name;
        }) || [];
        for (let slot = 1; slot <= 30; slot++) {
          const column = headers.indexOf('J' + slot);
          if (column < 0) continue;
          judgeSlots[slot] = true;
          const score = number(row[column]);
          if (score === null) continue;
          scoreRows.push({ teamId: team.no, juriId: 'J' + slot, itemCode: item.code, score: score });
          if (!teamScores[team.no]) teamScores[team.no] = Object.create(null);
          if (!teamScores[team.no][item.code]) teamScores[team.no][item.code] = Object.create(null);
          teamScores[team.no][item.code][slot] = score;
        }
      });
    });
    const teams = participants.map(function (team) {
      const timer = timerByTeam[team.no] || [];
      const status = String(timer[7] || team.participantStatus || '').trim().toUpperCase();
      return {
        teamId: team.no, no: team.no, name: team.team || team.school || team.no,
        school: team.school, coach: team.coach, whatsapp: team.whatsapp,
        status: status, dq: status === 'DQ', timer: timer,
        scoreCaps: {
          PERINGKAT: rankCapIndex >= 0 && timer[rankCapIndex] !== ''
            ? Number(timer[rankCapIndex]) : null,
          UMUM: generalCapIndex >= 0 && timer[generalCapIndex] !== ''
            ? Number(timer[generalCapIndex]) : null
        }
      };
    });
    const rankPenaltyIndex = timerHeaders.indexOf('Penalti_Peringkat');
    const generalPenaltyIndex = timerHeaders.indexOf('Penalti_Umum');
    const penalties = teams.reduce(function (result, team) {
      const rankPoints = rankPenaltyIndex >= 0 ? number(team.timer[rankPenaltyIndex]) : null;
      const generalPoints = generalPenaltyIndex >= 0 ? number(team.timer[generalPenaltyIndex]) : null;
      const hasTypedPenalties = rankPoints !== null || generalPoints !== null;
      const legacyTotal = number(team.timer[6]);
      const entries = hasTypedPenalties
        ? [
          { type: 'PERINGKAT', points: rankPoints || 0 },
          { type: 'UMUM', points: generalPoints || 0 }
        ]
        : [{ type: 'UMUM', points: legacyTotal || 0 }];
      entries.forEach(function (item) {
        if (item.points !== 0) result.push({
            teamId: team.teamId, type: item.type, points: Math.abs(item.points)
        });
      });
      return result;
    }, []);
    let result = { gelar: [] };
    if (awards.length && global.RekapHitung && typeof global.RekapHitung.hitung === 'function') {
      result = global.RekapHitung.hitung({
        teams: teams, aspects: aspects, rubric: rubric, scores: scoreRows,
        penalties: penalties, awards: awards, finalTieBreakRule: finalTieBreakRule
      });
    }
    const rankingByAward = Object.create(null);
    result.gelar.forEach(function (award) {
      rankingByAward[award.code] = award.rankings;
    });
    const perJuri = global.RekapHitung && global.RekapHitung.totalPerJuri
      ? global.RekapHitung.totalPerJuri(scoreRows, rubric) : [];
    const perAspek = global.RekapHitung && global.RekapHitung.totalPerAspek
      ? global.RekapHitung.totalPerAspek(scoreRows, rubric) : [];
    const judgeNames = Object.create(null);
    activeJudges.forEach(function (judge) { judgeNames[judge.slot] = judge.name; });
    Object.keys(judgeSlots).forEach(function (slot) {
      if (!judgeNames[slot]) judgeNames[slot] = 'Juri ' + slot;
    });
    return {
      grade: grade, participants: participants, teams: teams, aspects: aspects, rubric: rubric,
      awards: awards, finalTieBreakRule: finalTieBreakRule, scoreRows: scoreRows, teamScores: teamScores,
      judgeSlots: Object.keys(judgeSlots).map(Number).sort(function (a, b) { return a - b; }),
      judgeNames: judgeNames, timers: timerByTeam, penalties: penalties, rankings: result.gelar,
      rankingByAward: rankingByAward, perJuri: perJuri, perAspek: perAspek
    };
  }

  function rankingForTeam(model, awardCode, teamNo) {
    const rows = model.rankingByAward[awardCode] || [];
    return rows.find(function (row) { return row.teamId === teamNo; }) || null;
  }

  function displayColumns(model) {
    const columns = [
      { id: 'rank', label: 'Peringkat' },
      { id: 'no', label: 'No. Tampil' },
      { id: 'team', label: 'Nama Tim' },
      { id: 'school', label: 'Nama Sekolah' },
      { id: 'score', label: 'Nilai Bersih' },
      { id: 'timer', label: 'Waktu' }
    ];
    model.awards.forEach(function (award) {
      columns.push({ id: 'award:' + award.code, label: award.name });
    });
    return columns;
  }

  function liveRowValue(model, team, column) {
    const baseAward = model.awards[0];
    const base = baseAward ? rankingForTeam(model, baseAward.code, team.no) : null;
    if (column.id === 'rank') return base && base.rank !== null ? String(base.rank) : (team.status === 'DQ' ? 'DQ' : '—');
    if (column.id === 'no') return team.no;
    if (column.id === 'team') return team.team;
    if (column.id === 'school') return team.school;
    if (column.id === 'score') return base ? format(base.netScore) : '—';
    if (column.id === 'timer') return team.timer[5] === '' || team.timer[5] == null ? '—' : String(team.timer[5]) + ' dtk';
    if (column.id.indexOf('award:') === 0) {
      const row = rankingForTeam(model, column.id.slice(6), team.no);
      return row && row.rank !== null ? 'Peringkat ' + row.rank : (team.status === 'DQ' ? 'DQ' : '—');
    }
    return '';
  }

  function buildLiveView(ctx, grade, config) {
    const model = readModel(ctx, grade);
    const available = displayColumns(model);
    const settings = config || {};
    const wanted = Array.isArray(settings.columns) ? settings.columns.map(String) : [];
    let columns = (wanted.length ? wanted : ['rank', 'no', 'school', 'score'])
      .map(function (id) { return available.find(function (item) { return item.id === id; }); })
      .filter(Boolean);
    if (!columns.length) columns = ['rank', 'no', 'school', 'score'].map(function (id) {
      return available.find(function (item) { return item.id === id; });
    }).filter(Boolean);
    const mode = settings.order === 'nomor' ? 'nomor' : 'peringkat';
    const rows = model.teams.slice().sort(function (a, b) {
      if (mode === 'nomor') return new Intl.Collator('id', { numeric: true }).compare(a.no, b.no);
      const award = model.awards[0];
      const rankA = award ? rankingForTeam(model, award.code, a.no) : null;
      const rankB = award ? rankingForTeam(model, award.code, b.no) : null;
      const placeA = rankA && rankA.rank !== null ? rankA.rank : Number.MAX_SAFE_INTEGER;
      const placeB = rankB && rankB.rank !== null ? rankB.rank : Number.MAX_SAFE_INTEGER;
      return placeA - placeB || new Intl.Collator('id', { numeric: true }).compare(a.no, b.no);
    }).map(function (team) {
      const baseAward = model.awards[0];
      const baseRanking = baseAward ? rankingForTeam(model, baseAward.code, team.no) : null;
      return {
        team: team,
        rank: baseRanking && baseRanking.rank !== null ? baseRanking.rank : null,
        values: columns.map(function (column) {
          return liveRowValue(model, team, column);
        })
      };
    });
    return {
      eventName: String((ctx.state.overview || {}).Nama_Event || ctx.kodeEvent || ''),
      organizer: String((ctx.state.overview || {}).Instansi_Penyelenggara_Event || ''),
      logoUrl: String((ctx.state.overview || {}).Logo_URL || ''),
      jenjang: grade, columns: columns, rows: rows, awards: model.awards
    };
  }

  function loadLiveConfig(ctx, grade, model) {
    const storageKey = 'rekap-live-columns:' + ctx.kodeEvent + ':' + grade;
    let saved = null;
    try { saved = JSON.parse(global.localStorage.getItem(storageKey) || 'null'); } catch (error) {
      state.message = 'Konfigurasi Live Score tersimpan tidak dapat dibaca: ' + error.message;
    }
    const validIds = displayColumns(model).map(function (column) { return column.id; });
    if (!saved || !Array.isArray(saved.columns)) {
      return { storageKey: storageKey, columns: validIds.slice(0, 4), order: 'peringkat' };
    }
    const columns = saved.columns.filter(function (id, index, list) {
      return validIds.indexOf(id) !== -1 && list.indexOf(id) === index;
    });
    return {
      storageKey: storageKey,
      columns: columns.length ? columns : validIds.slice(0, 4),
      order: saved.order === 'nomor' ? 'nomor' : 'peringkat'
    };
  }

  function saveLiveConfig(config) {
    try {
      global.localStorage.setItem(config.storageKey, JSON.stringify({
        columns: config.columns, order: config.order
      }));
      state.message = 'Konfigurasi Live Score tersimpan pada perangkat ini.';
    } catch (error) {
      state.message = 'Konfigurasi Live Score gagal disimpan: ' + (error.message || 'penyimpanan ditolak.');
    }
  }

  function renderStandings(model) {
    if (!model.awards.length) {
      return '<section class="card"><h3>Klasemen Gelar</h3><p class="hint">Belum ada gelar tersimpan pada Sub-Tab 3B.</p></section>';
    }
    const groups = [
      { title: 'Utama / Harapan', codes: ['JUARA-UTAMA'] },
      { title: 'Umum', codes: ['JUARA-UMUM'] },
      { title: 'Best', prefix: 'BEST-' },
      { title: 'Favorit', codes: ['JUARA-FAVORIT'] },
      { title: 'Gelar Lainnya' }
    ];
    const rendered = Object.create(null);
    model.rankings.forEach(function (award) {
      const code = String(award.code || '').toUpperCase();
      const group = groups.find(function (item) {
        return (item.codes && item.codes.indexOf(code) !== -1) ||
          (item.prefix && code.indexOf(item.prefix) === 0);
      }) || groups[groups.length - 1];
      if (!rendered[group.title]) rendered[group.title] = [];
      rendered[group.title].push(award);
    });
    return groups.filter(function (group) {
      return rendered[group.title] && rendered[group.title].length;
    }).map(function (group) {
      const groupCards = rendered[group.title].map(function (award) {
        const rows = award.rankings.map(function (entry) {
          const team = model.participants.find(function (item) { return item.no === entry.teamId; }) || {};
          return '<tr><td class="sticky-col sticky-col-0">' + esc(entry.teamId) +
            '</td><td class="sticky-col sticky-col-1">' + esc(team.school || '—') +
            '</td><td>' + (entry.rank === null ? (entry.status === 'DQ' ? 'DQ' : '—') : entry.rank) +
            '</td><td>' + esc(team.team || '—') + '</td><td>' + format(entry.score) +
            '</td><td>' + format(entry.penalty) + '</td><td>' + format(entry.netScore) +
            '</td><td>' + esc(entry.status) + '</td></tr>';
        }).join('');
        return '<section class="card"><h4>' + esc(award.name) +
          '</h4><div class="table-wrap champion-table-wrap"><table class="tbl champion-table"><thead><tr>' +
          '<th class="sticky-col sticky-col-0">No. Tampil</th><th class="sticky-col sticky-col-1">Nama Sekolah</th>' +
          '<th>Peringkat</th><th>Nama Tim</th><th>Nilai</th><th>Potongan</th><th>Nilai Bersih</th><th>Status</th>' +
          '</tr></thead><tbody>' + (rows || '<tr><td colspan="8">Belum ada nilai untuk klasemen.</td></tr>') +
          '</tbody></table></div></section>';
      }).join('');
      return '<section class="champion-award-group"><h3>' + esc(group.title) + '</h3>' + groupCards + '</section>';
    }).join('');
  }

  function renderMatrix(model) {
    const headings = ['No. Tampil', 'Nama Sekolah', 'Nama Tim'];
    const scoreColumns = [];
    model.rubric.forEach(function (item) {
      model.judgeSlots.forEach(function (slot) {
        scoreColumns.push({ label: item.name + ' · ' + (model.judgeNames[slot] || ('Juri ' + slot)),
          get: function (team) {
            const values = model.teamScores[team.no] && model.teamScores[team.no][item.code];
            return values && values[slot] !== undefined ? format(values[slot]) : '—';
          } });
      });
    });
    const juryTotals = model.judgeSlots.map(function (slot) {
      return { label: 'Total ' + (model.judgeNames[slot] || ('Juri ' + slot)),
        get: function (team) {
          const entry = model.perJuri.find(function (row) {
            return row.teamId === team.no && row.juriId === 'J' + slot;
          });
          return entry ? format(entry.total) : '—';
        } };
    });
    const aspectTotals = model.aspects.map(function (aspect) {
      return { label: 'Total Aspek · ' + aspect.name, get: function (team) {
        const entry = model.perAspek.find(function (row) {
          return row.teamId === team.no && row.aspectCode === aspect.code;
        });
        return entry ? format(entry.total) : '—';
      } };
    });
    const totalColumns = scoreColumns.concat(juryTotals, aspectTotals, [{
      label: 'Total Nilai', get: function (team) {
        return model.scoreRows.reduce(function (sum, row) {
          return row.teamId === team.no ? sum + row.score : sum;
        }, 0);
      }
    }]);
    const header = headings.map(function (label, index) {
      return '<th class="' + (index < 2 ? 'sticky-col sticky-col-' + index : '') + '">' + esc(label) + '</th>';
    }).concat(totalColumns.map(function (column) { return '<th>' + esc(column.label) + '</th>'; })).join('');
    const body = model.participants.map(function (team) {
      const cells = [team.no, team.school || '—', team.team || '—'].map(function (value, index) {
        return '<td class="' + (index < 2 ? 'sticky-col sticky-col-' + index : '') + '">' +
          esc(value) + '</td>';
      });
      totalColumns.forEach(function (column) {
        const value = column.get(team);
        cells.push('<td>' + (typeof value === 'number' ? format(value) : esc(value)) + '</td>');
      });
      return '<tr>' + cells.join('') + '</tr>';
    }).join('');
    return '<section class="card"><h3>Matriks Nilai Lengkap · ' + esc(model.grade) +
      '</h3><p class="hint">Nilai per aba-aba per Juri, total per Juri, total per aspek, dan total nilai. ' +
      'Angka bantu Tie-Breaker tidak ditampilkan.</p><div class="table-wrap champion-matrix-wrap">' +
      '<table class="tbl champion-table champion-matrix"><thead><tr>' + header +
      '</tr></thead><tbody>' + (body || '<tr><td colspan="' + (3 + totalColumns.length) +
      '">Belum ada peserta pada jenjang ini.</td></tr>') + '</tbody></table></div></section>';
  }

  function renderLiveBuilder(model, config) {
    const columns = displayColumns(model);
    const options = columns.map(function (column) {
      const checked = config.columns.indexOf(column.id) !== -1;
      const orderIndex = config.columns.indexOf(column.id);
      return '<li class="live-column-option" data-live-column="' + esc(column.id) + '">' +
        '<label><input type="checkbox" data-live-check="' + esc(column.id) + '"' +
        (checked ? ' checked' : '') + '> ' + esc(column.label) + '</label>' +
        (checked ? '<span class="live-column-order">Kolom ' + (orderIndex + 1) + '</span>' +
          '<button type="button" class="btn btn-sm btn-outline" data-live-move="-1" aria-label="Geser ' +
          esc(column.label) + ' ke kiri"' + (orderIndex === 0 ? ' disabled' : '') + '>←</button>' +
          '<button type="button" class="btn btn-sm btn-outline" data-live-move="1" aria-label="Geser ' +
          esc(column.label) + ' ke kanan"' + (orderIndex === config.columns.length - 1 ? ' disabled' : '') +
          '>→</button>' : '') + '</li>';
    }).join('');
    return '<section class="card live-builder"><div class="card-title"><div><h3>Generator Link Live Score</h3>' +
      '<p class="hint">Pilih kolom, atur urutannya, lalu bagikan tautan.</p></div>' +
      '<button class="btn btn-outline btn-sm" type="button" data-live-copy>Salin Link</button></div>' +
      '<div class="live-builder-controls"><label class="field"><span>Urutan baris</span><select class="input" ' +
      'data-live-order><option value="peringkat"' + (config.order === 'peringkat' ? ' selected' : '') +
      '>Peringkat</option><option value="nomor"' + (config.order === 'nomor' ? ' selected' : '') +
      '>Nomor tampil</option></select></label><p class="hint">Urutan kolom kiri ke kanan mengikuti tombol panah.</p></div>' +
      '<ol class="live-column-list">' + options + '</ol><input class="input live-link-output" readonly ' +
      'aria-label="Tautan Live Score" value="' + esc(liveHref(state.ctx, state.jenjang, config)) + '">' +
      '</section>';
  }

  function liveHref(ctx, grade, config) {
    const path = String(global.location.pathname || '').replace(/[^/]*$/, 'livescore.html');
    const url = new URL(path, global.location.href);
    url.searchParams.set('event', ctx.kodeEvent || '');
    url.searchParams.set('jenjang', grade);
    url.searchParams.set('kolom', config.columns.join(','));
    url.searchParams.set('urutan', config.order);
    return url.href;
  }

  function cueCards(model) {
    const cards = [];
    model.awards.slice().sort(function (a, b) { return a.mcOrder - b.mcOrder; }).forEach(function (award) {
      const winners = (model.rankingByAward[award.code] || []).filter(function (entry) {
        return entry.rank !== null && entry.rank <= award.winners;
      }).sort(function (a, b) { return b.rank - a.rank || a.teamId.localeCompare(b.teamId); });
      winners.forEach(function (entry) {
        const team = model.participants.find(function (item) { return item.no === entry.teamId; }) || {};
        cards.push({
          award: award.name, no: team.no || entry.teamId, school: team.school || '—',
          team: team.team || '—', rank: entry.rank, netScore: entry.netScore
        });
      });
    });
    return cards;
  }

  function renderCueCards(model) {
    const cards = cueCards(model);
    return '<section class="card"><div class="card-title"><div><h3>Cue Card MC</h3>' +
      '<p class="hint">Mengikuti Urutan MC pada Sub-Tab 3B; peringkat tiap gelar dibacakan dari terbawah ke atas.</p>' +
      '</div><div class="cue-actions"><label class="field"><span>Kertas</span><select class="input" data-paper>' +
      '<option value="F4">F4</option><option value="A4">A4</option></select></label>' +
      '<button type="button" class="btn btn-outline" data-print-cue>Cetak Cue Card</button></div></div>' +
      '<div class="cue-screen-list">' + cards.map(function (card) {
        return '<article class="cue-screen-card"><span>' + esc(card.award) + '</span><strong>' +
          esc(card.team) + '</strong><small>' + esc(card.school) + ' · No. Tampil ' + esc(card.no) +
          ' · Peringkat ' + card.rank + '</small></article>';
      }).join('') + (cards.length ? '' : '<p class="hint">Belum ada pemenang untuk ditampilkan.</p>') +
      '</div><button type="button" class="btn btn-outline" data-print-minutes>Cetak Berita Acara Juara</button></section>';
  }

  function printHelper(node, paper) {
    const printer = global.printSheet || (global.RekapTabSetting && global.RekapTabSetting.printSheet);
    if (typeof printer !== 'function') throw new Error('Modul cetak umum belum tersedia.');
    const overview = state.ctx.state.overview || {};
    return printer(node, {
      paper: paper, eventName: overview.Nama_Event || state.ctx.kodeEvent,
      logoUrl: overview.Logo_URL || ''
    });
  }

  function printableNode(title, content) {
    const node = document.createElement('section');
    node.className = 'champion-print';
    node.innerHTML = '<h2 style="margin:0 0 8px;text-align:center">' + esc(title) + '</h2>' + content;
    return node;
  }

  function printMinutes(model, paper) {
    const rows = model.rankings.map(function (award) {
      return (award.rankings || []).filter(function (entry) {
        return entry.rank !== null && entry.rank <= Math.max(1,
          (model.awards.find(function (item) { return item.code === award.code; }) || {}).winners || 1);
      }).map(function (entry) {
        const team = model.participants.find(function (item) { return item.no === entry.teamId; }) || {};
        return '<tr><td>' + esc(award.name) + '</td><td>' + entry.rank + '</td><td>' +
          esc(team.no || entry.teamId) + '</td><td>' + esc(team.team || '—') + '</td><td>' +
          esc(team.school || '—') + '</td><td>' + format(entry.netScore) + '</td></tr>';
      }).join('');
    }).join('');
    const content = '<p>Jenjang: ' + esc(model.grade) + ' · Tanggal: ' +
      esc((state.ctx.state.overview || {}).Tanggal || '________________') + '</p>' +
      '<table><thead><tr><th>Gelar</th><th>Peringkat</th><th>No. Tampil</th><th>Nama Tim</th>' +
      '<th>Nama Sekolah</th><th>Nilai Bersih</th></tr></thead><tbody>' + rows +
      '</tbody></table><div style="display:flex;justify-content:space-between;margin-top:55px">' +
      '<div>Ketua Penyelenggara<br><br><br>(_____________________)</div>' +
      '<div>Ketua Dewan Juri<br><br><br>(_____________________)</div></div>';
    printHelper(printableNode('Berita Acara Juara', content), paper);
  }

  function printCue(model, paper) {
    const cards = cueCards(model);
    const content = cards.map(function (card, index) {
      return '<article style="height:250mm;display:flex;flex-direction:column;justify-content:center;' +
        'align-items:center;text-align:center;page-break-after:' + (index === cards.length - 1 ? 'auto' : 'always') +
        ';border:1px solid #0D1B2A;padding:16mm;margin-bottom:8mm"><p style="font-size:18pt">' +
        esc(card.award) + '</p><h1 style="font-size:28pt">' + esc(card.team) + '</h1><h2>' +
        esc(card.school) + '</h2><p>No. Tampil ' + esc(card.no) + '</p><strong>Peringkat ' +
        card.rank + '</strong></article>';
    }).join('');
    printHelper(printableNode('Cue Card MC · ' + model.grade, content ||
      '<p>Belum ada pemenang yang dapat dibacakan.</p>'), paper);
  }

  function renderTeamDetail(model, team) {
    const timer = team.timer || [];
    const rows = model.rubric.map(function (item) {
      const values = model.judgeSlots.map(function (slot) {
        const scoreMap = model.teamScores[team.no] && model.teamScores[team.no][item.code];
        return scoreMap && scoreMap[slot] !== undefined ? format(scoreMap[slot]) : '—';
      });
      const sum = values.reduce(function (total, value) {
        return value === '—' ? total : total + (number(value) || 0);
      }, 0);
      return { item: item, values: values, sum: sum };
    });
    return { rows: rows, timer: timer };
  }

  function wrapText(text, font, size, maxWidth) {
    const words = String(text || '').split(/\s+/);
    const lines = [];
    let line = '';
    words.forEach(function (word) {
      const next = line ? line + ' ' + word : word;
      if (line && font.widthOfTextAtSize(next, size) > maxWidth) {
        lines.push(line);
        line = word;
      } else line = next;
    });
    if (line) lines.push(line);
    return lines;
  }

  async function createTeamPdf(model, team, paper) {
    if (!global.PDFLib || !global.PDFLib.PDFDocument) {
      throw new Error('pdf-lib belum termuat. Periksa koneksi CDN lalu muat ulang halaman.');
    }
    const pdf = await global.PDFLib.PDFDocument.create();
    const font = await pdf.embedFont(global.PDFLib.StandardFonts.Helvetica);
    const bold = await pdf.embedFont(global.PDFLib.StandardFonts.HelveticaBold);
    const mm = function (value) { return value * 72 / 25.4; };
    const size = paper === 'F4' ? [mm(215), mm(330)] : [mm(210), mm(297)];
    const margin = 30;
    const { rows, timer } = renderTeamDetail(model, team);
    let page;
    let y;
    const beginPage = function () {
      page = pdf.addPage(size);
      y = size[1] - margin;
      page.drawText('Rekap Andalan · ' + String((state.ctx.state.overview || {}).Nama_Event ||
        state.ctx.kodeEvent), { x: margin, y: y, size: 12, font: bold });
      y -= 18;
      page.drawText('Rincian Nilai Per Tim · ' + model.grade, { x: margin, y: y, size: 10, font: bold });
      y -= 18;
      return page;
    };
    beginPage();
    const info = [
      'No. Tampil: ' + team.no + '    Nama Tim: ' + (team.team || '—'),
      'Nama Sekolah: ' + (team.school || '—'),
      'Pelatih: ' + (team.coach || '—') + '    No. WA: ' + (team.whatsapp || '—')
    ];
    info.forEach(function (line) {
      if (y < margin + 16) beginPage();
      page.drawText(line, { x: margin, y: y, size: 9, font: font });
      y -= 14;
    });
    const headers = ['Aba-aba'].concat(model.judgeSlots.map(function (slot) {
      return (model.judgeNames[slot] || ('Juri ' + slot)) + ' (J' + slot + ')';
    })).concat(['Total']);
    const colWidth = (size[0] - margin * 2) / headers.length;
    const drawRow = function (cells, isHeader) {
      const fontSize = 8;
      const lineSets = cells.map(function (text, index) {
        return wrapText(text, isHeader ? bold : font, fontSize, colWidth - 8);
      });
      const lineCount = Math.max.apply(null, lineSets.map(function (lines) { return lines.length; }));
      const rowHeight = Math.max(18, lineCount * 10 + 6);
      if (y - rowHeight < margin) beginPage();
      page.drawRectangle({
        x: margin, y: y - rowHeight, width: size[0] - margin * 2, height: rowHeight,
        borderColor: global.PDFLib.rgb(0.05, 0.11, 0.16), borderWidth: 0.5
      });
      lineSets.forEach(function (lines, index) {
        lines.forEach(function (line, lineIndex) {
          page.drawText(line, { x: margin + index * colWidth + 4,
            y: y - 12 - lineIndex * 10, size: fontSize, font: isHeader ? bold : font });
        });
        if (index > 0) page.drawLine({
          start: { x: margin + index * colWidth, y: y },
          end: { x: margin + index * colWidth, y: y - rowHeight },
          thickness: 0.5, color: global.PDFLib.rgb(0.05, 0.11, 0.16)
        });
      });
      y -= rowHeight;
    };
    drawRow(headers, true);
    rows.forEach(function (entry) {
      drawRow([entry.item.name].concat(entry.values, [format(entry.sum)]), false);
    });
    if (y < margin + 58) beginPage();
    y -= 12;
    page.drawText('Durasi: ' + (timer[5] === '' || timer[5] == null ? '—' : timer[5] + ' detik'),
      { x: margin, y: y, size: 9, font: bold });
    y -= 14;
    page.drawText('Penalti tersimpan: ' + format(number(timer[6]) || 0) + ' poin · Status: ' +
      String(timer[7] || 'BELUM'), { x: margin, y: y, size: 9, font: font });
    const bytes = await pdf.save();
    if (bytes.length > 8 * 1024 * 1024) throw new Error('PDF melebihi batas unggah 8 MB.');
    return bytes;
  }

  function bytesToBase64(bytes) {
    let binary = '';
    for (let start = 0; start < bytes.length; start += 0x8000) {
      binary += String.fromCharCode.apply(null, bytes.subarray(start, start + 0x8000));
    }
    return global.btoa(binary);
  }

  function txId() {
    return global.RekapDB && typeof global.RekapDB.generateUUID === 'function'
      ? global.RekapDB.generateUUID()
      : 'champ-' + Date.now() + '-' + Math.random().toString(16).slice(2);
  }

  function showMessage(message, type) {
    state.message = message || '';
    const node = state.panel && state.panel.querySelector('[data-champion-message]');
    if (node) {
      node.textContent = state.message;
      node.className = 'champion-message' + (type ? ' ' + type : '');
    }
  }

  function messageBox(ok, text) {
    if (global.Swal && typeof global.Swal.fire === 'function') {
      return global.Swal.fire({ icon: ok ? 'success' : 'error', title: ok ? 'Berhasil' : 'Gagal',
        text: text, confirmButtonText: 'Tutup' });
    }
    global.alert(text);
    return Promise.resolve();
  }

  function matrixForExport(model) {
    const header = ['No_Tampil', 'Nama_Tim', 'Nama_Sekolah', 'Status'];
    model.aspects.forEach(function (aspect) {
      model.judgeSlots.forEach(function (slot) {
        header.push(aspect.code + '_J' + slot);
      });
      header.push(aspect.code + '_TOTAL');
    });
    model.judgeSlots.forEach(function (slot) { header.push('TOTAL_J' + slot); });
    header.push('TOTAL_NILAI', 'Durasi_Detik', 'Penalti_Poin');
    model.awards.forEach(function (award) {
      header.push('PERINGKAT_' + award.code, 'POTONGAN_' + award.code, 'NILAI_BERSIH_' + award.code);
    });
    const rows = model.participants.map(function (team) {
      const timer = model.timers[team.no] || [];
      const row = [team.no, team.team, team.school, team.participantStatus];
      model.aspects.forEach(function (aspect) {
        const aspectItems = model.rubric.filter(function (item) { return item.aspectCode === aspect.code; });
        let aspectSum = 0;
        model.judgeSlots.forEach(function (slot) {
          const subtotal = aspectItems.reduce(function (sum, item) {
            const value = model.teamScores[team.no] && model.teamScores[team.no][item.code]
              ? model.teamScores[team.no][item.code][slot] : undefined;
            if (value !== undefined) aspectSum += value;
            return sum + (value === undefined ? 0 : value);
          }, 0);
          row.push(aspectItems.some(function (item) {
            return model.teamScores[team.no] && model.teamScores[team.no][item.code] &&
              model.teamScores[team.no][item.code][slot] !== undefined;
          }) ? subtotal : '');
        });
        row.push(aspectSum);
      });
      model.judgeSlots.forEach(function (slot) {
        const total = model.perJuri.find(function (item) {
          return item.teamId === team.no && item.juriId === 'J' + slot;
        });
        row.push(total ? total.total : '');
      });
      row.push(model.scoreRows.reduce(function (sum, item) {
        return item.teamId === team.no ? sum + item.score : sum;
      }, 0), timer[5] || '', timer[6] || '');
      model.awards.forEach(function (award) {
        const ranking = rankingForTeam(model, award.code, team.no);
        row.push(ranking && ranking.rank !== null ? ranking.rank : ranking ? 'DQ' : '',
          ranking ? ranking.penalty : '', ranking ? ranking.netScore : '');
      });
      return row;
    });
    return [header].concat(rows);
  }

  function rankingForExport(model) {
    const header = ['Kode_Gelar', 'Nama_Gelar', 'Peringkat', 'No_Tampil', 'Nama_Tim',
      'Nama_Sekolah', 'Nilai', 'Potongan', 'Nilai_Bersih', 'Status'];
    const rows = [];
    model.rankings.forEach(function (award) {
      award.rankings.forEach(function (entry) {
        const team = model.participants.find(function (item) { return item.no === entry.teamId; }) || {};
        rows.push([award.code, award.name, entry.rank === null ? 'DQ' : entry.rank, entry.teamId,
          team.team || '', team.school || '', entry.score, entry.penalty, entry.netScore, entry.status]);
      });
    });
    return [header].concat(rows);
  }

  function teamTabForExport(model, team) {
    const header = ['Kode_Aba', 'Nama_Aba', 'Kategori', 'Kode_Aspek', 'Nama_Aspek']
      .concat(model.judgeSlots.map(function (slot) {
        return 'J' + slot + '_' + (model.judgeNames[slot] || ('Juri ' + slot));
      })).concat(['Total_Per_Aba', 'Durasi_Detik', 'Penalti_Poin']);
    const rows = model.rubric.map(function (item) {
      const aspect = model.aspects.find(function (row) { return row.code === item.aspectCode; }) || {};
      const scores = model.judgeSlots.map(function (slot) {
        const values = model.teamScores[team.no] && model.teamScores[team.no][item.code];
        return values && values[slot] !== undefined ? values[slot] : '';
      });
      const total = scores.reduce(function (sum, value) {
        return sum + (value === '' ? 0 : Number(value));
      }, 0);
      return [item.code, item.name, item.category, item.aspectCode, aspect.name || '']
        .concat(scores, [total, '', '']);
    });
    const timer = model.timers[team.no] || [];
    const durationRow = Array(header.length).fill('');
    durationRow[1] = 'Durasi (detik)';
    durationRow[header.length - 2] = timer[5] || '';
    const penaltyRow = Array(header.length).fill('');
    penaltyRow[1] = 'Penalti tersimpan';
    penaltyRow[header.length - 1] = timer[6] || '';
    rows.push(durationRow);
    rows.push(penaltyRow);
    return [header].concat(rows);
  }

  function buildExportTables(model) {
    return {
      olahData: matrixForExport(model),
      ranking: rankingForExport(model),
      teamTabs: model.participants.map(function (team) {
        return { noTampil: team.no, values: teamTabForExport(model, team) };
      })
    };
  }

  function render(panel, ctx) {
    const grade = ctx.jenjang;
    const sectionHead = '<div class="section-head dashboard-section-head"><div class="section-head-copy">' +
      '<span class="eyebrow">HASIL KEJUARAAN</span><h2 class="display">REKAP JUARA</h2></div></div>';
    if (!ctx.kodeEvent || JENJANG.indexOf(grade) === -1) {
      panel.innerHTML = sectionHead + '<section class="card"><h2>Rekap Juara</h2>' +
        '<p class="hint">Pilih event dan jenjang aktif untuk melihat klasemen.</p></section>';
      return;
    }
    if (!global.RekapHitung || typeof global.RekapHitung.hitung !== 'function') {
      panel.innerHTML = sectionHead + '<section class="card"><h2>Rekap Juara</h2>' +
        '<p class="banner error">Mesin perhitungan Rekap Juara belum tersedia.</p></section>';
      return;
    }
    const model = readModel(ctx, grade);
    const config = loadLiveConfig(ctx, grade, model);
    const teams = model.participants.map(function (team) {
      return '<option value="' + esc(team.no) + '">' + esc(team.no + ' — ' +
        (team.team || team.school || 'Peserta')) + '</option>';
    }).join('');
    const status = String((ctx.state.overview || {}).Freeze_Klasemen || '').toUpperCase() === 'TRUE'
      ? '<span class="badge badge-amber">Klasemen dibekukan</span>' : '';
    panel.innerHTML = sectionHead + '<div class="champion-root"><section class="card champion-heading"><div><h2>Rekap Juara · ' +
      esc(grade) + '</h2><p class="hint">Klasemen per gelar dan matriks nilai per Juri.</p></div>' +
      status + '</section>' + renderStandings(model) + renderMatrix(model) + renderLiveBuilder(model, config) +
      renderCueCards(model) + '<section class="card champion-actions"><h3>PDF Rincian Nilai Per Tim</h3>' +
      '<div class="champion-action-row"><label class="field"><span>Pilih tim</span><select class="input" ' +
      'data-pdf-team>' + (teams || '<option value="">Belum ada peserta</option>') + '</select></label>' +
      '<label class="field"><span>Ukuran kertas</span><select class="input" data-pdf-paper>' +
      '<option value="F4">F4</option><option value="A4">A4</option></select></label>' +
      '<button type="button" class="btn btn-navy" data-team-pdf' + (teams ? '' : ' disabled') +
      '>Buat &amp; Simpan PDF</button><button type="button" class="btn btn-outline" data-whatsapp' +
      (teams ? '' : ' disabled') + '>Buka WhatsApp Pelatih</button></div><div data-pdf-result></div></section>' +
      '<section class="card champion-actions"><h3>Ekspor dan Cadangan</h3><p class="hint">Ekspor membuat Google Sheets ' +
      'tersendiri di folder event dengan tab olah data, ranking, dan rincian tiap tim.</p>' +
      '<div class="champion-action-row"><button type="button" class="btn btn-outline" data-export' +
      (model.participants.length ? '' : ' disabled') + '>Ekspor Rekap Rinci ke Google Sheets</button>' +
      '<button type="button" class="btn btn-outline" data-backup>Backup Database Event</button></div>' +
      '<div data-export-result></div></section><p class="champion-message" data-champion-message role="status">' +
      esc(state.message) + '</p></div>';
    bind(panel, ctx, model, config);
  }

  async function uploadPdf(ctx, model, team, paper, panel) {
    const bytes = await createTeamPdf(model, team, paper);
    const base64 = bytesToBase64(bytes);
    const filename = 'Rincian_Nilai_' + gradeKey(model.grade) + '_' + safeTeamNo(team.no) + '_' +
      new Date().toISOString().slice(0, 10) + '.pdf';
    const result = await global.RekapApi.post('uploadFile', {
      transaction_id: txId(), kodeEvent: ctx.kodeEvent, kind: 'rekap-pdf',
      jenjang: model.grade, noTampil: team.no, filename: filename,
      mimeType: 'application/pdf', base64: base64
    });
    if (!result || !result.ok) throw new Error((result && result.error) || 'PDF gagal disimpan ke Drive.');
    const container = panel.querySelector('[data-pdf-result]');
    if (container) container.innerHTML = '<p class="banner success">PDF berhasil disimpan ke Drive. ' +
      '<a href="' + esc(result.data.url || '') + '" target="_blank" rel="noopener">Buka berkas</a></p>';
    showMessage('PDF rincian nilai tim ' + team.no + ' tersimpan di Drive.');
  }

  async function exportWorkbook(ctx, model, panel) {
    showMessage('Menyusun ekspor Google Sheets…');
    const tables = buildExportTables(model);
    const result = await global.RekapApi.post('exportResultsWorkbook', {
      transaction_id: txId(), kodeEvent: ctx.kodeEvent, jenjang: model.grade,
      olahData: tables.olahData, ranking: tables.ranking, teamTabs: tables.teamTabs
    });
    if (!result || !result.ok) throw new Error((result && result.error) || 'Ekspor Google Sheets gagal.');
    const output = panel.querySelector('[data-export-result]');
    if (output) output.innerHTML = '<p class="banner success">Ekspor selesai. ' +
      '<a href="' + esc(result.data.url || '') + '" target="_blank" rel="noopener">Buka Google Sheets</a></p>';
    showMessage('Ekspor rekap rinci tersimpan di Drive.');
  }

  async function backupDatabase(ctx, panel) {
    const accepted = global.confirm('Buat salinan cadangan database event sekarang?');
    if (!accepted) return;
    const result = await global.RekapApi.post('backupEventDatabase', {
      transaction_id: txId(), kodeEvent: ctx.kodeEvent
    });
    if (!result || !result.ok) throw new Error((result && result.error) || 'Backup database gagal.');
    const output = panel.querySelector('[data-export-result]');
    if (output) output.innerHTML = '<p class="banner success">Backup database berhasil dibuat. ' +
      '<a href="' + esc(result.data.url || '') + '" target="_blank" rel="noopener">Buka cadangan</a></p>';
    showMessage('Backup database event berhasil dibuat.');
  }

  function bind(panel, ctx, model, config) {
    panel.onchange = function (event) {
      if (event.target.matches('[data-live-check]')) {
        const id = event.target.getAttribute('data-live-check');
        if (event.target.checked) {
          if (config.columns.indexOf(id) === -1) config.columns.push(id);
        } else config.columns = config.columns.filter(function (item) { return item !== id; });
        saveLiveConfig(config);
        render(panel, ctx);
      } else if (event.target.matches('[data-live-order]')) {
        config.order = event.target.value === 'nomor' ? 'nomor' : 'peringkat';
        saveLiveConfig(config);
        render(panel, ctx);
      }
    };
    panel.onclick = function (event) {
      const button = event.target.closest ? event.target.closest('button') : null;
      if (!button) return;
      if (button.hasAttribute('data-live-move')) {
        const id = button.closest('[data-live-column]').getAttribute('data-live-column');
        const index = config.columns.indexOf(id);
        const next = index + Number(button.getAttribute('data-live-move'));
        if (index >= 0 && next >= 0 && next < config.columns.length) {
          config.columns.splice(index, 1);
          config.columns.splice(next, 0, id);
          saveLiveConfig(config);
          render(panel, ctx);
        }
      } else if (button.hasAttribute('data-live-copy')) {
        const input = panel.querySelector('.live-link-output');
        if (global.navigator.clipboard && global.navigator.clipboard.writeText) {
          global.navigator.clipboard.writeText(input.value).then(function () {
            showMessage('Tautan Live Score berhasil disalin.');
          }).catch(function () { input.focus(); input.select(); showMessage('Tautan siap disalin secara manual.'); });
        } else {
          input.focus();
          input.select();
          showMessage('Tautan dipilih. Salin dengan Ctrl+C.');
        }
      } else if (button.hasAttribute('data-print-minutes')) {
        try { printMinutes(model, panel.querySelector('[data-paper]').value); }
        catch (error) { messageBox(false, error.message || 'Berita Acara tidak dapat dicetak.'); }
      } else if (button.hasAttribute('data-print-cue')) {
        try { printCue(model, panel.querySelector('[data-paper]').value); }
        catch (error) { messageBox(false, error.message || 'Cue Card tidak dapat dicetak.'); }
      } else if (button.hasAttribute('data-team-pdf')) {
        const team = model.participants.find(function (item) {
          return item.no === panel.querySelector('[data-pdf-team]').value;
        });
        if (!team) { showMessage('Pilih tim yang akan dibuatkan PDF.', 'error'); return; }
        button.disabled = true;
        uploadPdf(ctx, model, team, panel.querySelector('[data-pdf-paper]').value, panel)
          .catch(function (error) { showMessage(error.message || 'Pembuatan PDF gagal.', 'error'); })
          .finally(function () { button.disabled = false; });
      } else if (button.hasAttribute('data-whatsapp')) {
        const team = model.participants.find(function (item) {
          return item.no === panel.querySelector('[data-pdf-team]').value;
        });
        if (!team || !team.whatsapp) { showMessage('Nomor WhatsApp Pelatih belum tersedia.', 'warning'); return; }
        const phone = team.whatsapp.replace(/\D/g, '').replace(/^0/, '62');
        if (!phone) { showMessage('Nomor WhatsApp Pelatih tidak valid.', 'error'); return; }
        const link = 'https://wa.me/' + phone + '?text=' + encodeURIComponent(
          'Halo ' + (team.coach || 'Pelatih') + ', berikut informasi Rekap Andalan untuk ' +
          (team.team || team.school || team.no) + '.');
        global.open(link, '_blank', 'noopener');
      } else if (button.hasAttribute('data-export')) {
        button.disabled = true;
        exportWorkbook(ctx, model, panel).catch(function (error) {
          showMessage(error.message || 'Ekspor Google Sheets gagal.', 'error');
        }).finally(function () { button.disabled = false; });
      } else if (button.hasAttribute('data-backup')) {
        button.disabled = true;
        backupDatabase(ctx, panel).catch(function (error) {
          showMessage(error.message || 'Backup database gagal.', 'error');
        }).finally(function () { button.disabled = false; });
      }
    };
  }

  global.RekapTabRekapJuara = {
    init: function (panel, ctx) {
      if (!panel) return;
      state.panel = panel;
      state.ctx = ctx || {};
      state.jenjang = state.ctx.jenjang || '';
      try { render(panel, state.ctx); } catch (error) {
        panel.innerHTML = '<section class="card"><h2>Rekap Juara</h2><p class="banner error">' +
          esc(error.message || 'Data klasemen tidak dapat dimuat.') + '</p></section>';
      }
    },
    buildLiveView: buildLiveView
  };
})(window);

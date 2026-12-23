'use strict';

// These are display labels only. The manifest determines which sites exist.
const PortalPicker = (() => {
  const labels = {
    'elearning.utm.my': ['UTM', 'Universiti Teknologi Malaysia', 'eLearning'],
    'ebwise.mmu.edu.my': ['MMU', 'Multimedia University', 'eBwise'],
    'spectrum.um.edu.my': ['UM', 'Universiti Malaya', 'SPeCTRUM', '/', 'University of Malaya'],
    'kolektif.org': ['LW', 'Kolektif', 'LearnWorlds', '/', 'MAHSA UKM'],
    'newelearn.mahsa.edu.my': ['MAHSA', 'MAHSA University', 'e-Learning', '/moodle/', 'LMS elearn elearning Moodle'],
    'learninghub.upm.edu.my': ['UPM', 'Universiti Putra Malaysia', 'PutraBLAST', '/hub2/PutraBLAST.html'],
    'elearning.usm.my': ['USM', 'Universiti Sains Malaysia', 'eLearn'],
    'ukmfoliov2.ukm.my': ['UKM', 'Universiti Kebangsaan Malaysia', 'UKMFolio'],
    'learning.monash.edu': ['Monash', 'Monash University', 'Moodle'],
    'ulearn.utp.edu.my': ['UTP', 'Universiti Teknologi PETRONAS', 'ULearn'],
    'lms2.apiit.edu.my': ['APU', 'Asia Pacific University', 'Moodle', '/', 'APIIT Technology Innovation and Course Material'],
    'eleap.unimas.my': ['UNIMAS', 'Universiti Malaysia Sarawak', 'eLEAP Undergraduate', '/login/index.php', 'degree UG'],
    'pg.unimas.my': ['UNIMAS', 'Universiti Malaysia Sarawak', 'eLEAP Postgraduate', '/login/index.php', 'masters PhD PG'],
    'prau.unimas.my': ['UNIMAS', 'Universiti Malaysia Sarawak', 'eLEAP Pre-University', '/login/index.php', 'foundation prau PPPU pre university'],
    'goals.usim.edu.my': ['USIM', 'Universiti Sains Islam Malaysia', 'GOALS', '/', 'Global Open Access Learning System'],
    'learning.uum.edu.my': ['UUM', 'Universiti Utara Malaysia', 'Online Learning', '/ss2627/', 'UUMOL 2026/2027'],
    'itel.ums.edu.my': ['UMS', 'Universiti Malaysia Sabah', 'iTEL'],
    'elearn.imu.edu.my': ['IMU', 'IMU University', 'eLearn', '/', 'International Medical University'],
    'kalam.umpsa.edu.my': ['UMPSA', 'Universiti Malaysia Pahang Al-Sultan Abdullah', 'KALAM', '/', 'UMP Al Sultan'],
    'italeemc.iium.edu.my': ['IIUM', 'International Islamic University Malaysia', "iTa'LeEM", '/', 'UIAM Universiti Islam Antarabangsa Malaysia iTaleem iTa’LeEM'],
    'ulearn.utem.edu.my': ['UTeM', 'Universiti Teknikal Malaysia Melaka', 'ULearn', '/hub/'],
    'kelipundergrad.unisza.edu.my': ['UniSZA', 'Universiti Sultan Zainal Abidin', 'KeLIP Undergraduate', '/', 'diploma degree'],
    'kelipfoundation.unisza.edu.my': ['UniSZA', 'Universiti Sultan Zainal Abidin', 'KeLIP Foundation', '/', 'PUSPA asasi'],
    'kelipoffshore.unisza.edu.my': ['UniSZA', 'Universiti Sultan Zainal Abidin', 'KeLIP Offshore', '/', 'off campus off-campus'],
    'kelippostgrad.unisza.edu.my': ['UniSZA', 'Universiti Sultan Zainal Abidin', 'KeLIP Postgraduate', '/', 'master PhD'],
    'kelipmedic.unisza.edu.my': ['UniSZA', 'Universiti Sultan Zainal Abidin', 'KeLIP Medicine', '/', 'MBBS'],
    'moodle.nottingham.ac.uk': ['UNM', 'University of Nottingham Malaysia', 'Moodle', '/', 'UoN UNMC'],
    'mytimes.taylors.edu.my': ["Taylor's", "Taylor's University", 'myTIMeS', '/login/index.php', 'taylors taylor’s'],
    'wble-kpr.utar.edu.my': ['UTAR', 'Universiti Tunku Abdul Rahman', 'Kampar WBLE', '/wble-kpr/login/index.php', 'FEGT FICT FSc FCS CEE CFS IPSR'],
    'ewble-kpr.utar.edu.my': ['UTAR', 'Universiti Tunku Abdul Rahman', 'Kampar eWBLE', '/login/index.php', 'FAS FEd THP FBF'],
    'wble-sl.utar.edu.my': ['UTAR', 'Universiti Tunku Abdul Rahman', 'Sungai Long WBLE', '/wble-sl/login/index.php', 'SG Long FAM FCI FCS FEd CEE CFS IPSR'],
    'ewble-sl.utar.edu.my': ['UTAR', 'Universiti Tunku Abdul Rahman', 'Sungai Long eWBLE', '/login/index.php', 'SG Long LKC FES LKCFES'],
    'school.moodledemo.net': ['Demo', 'Mount Orange University', 'Moodle demo'],
    'qmplus.qmul.ac.uk': ['QMUL', 'Queen Mary University of London', 'QMplus'],
    'moodle.gsmd.ac.uk': ['GSMD', 'Guildhall School of Music & Drama', 'Moodle']
  };

  // Informational only. An unverified campus must never reach choose() or
  // the permissions API, even when it is the only search result.
  const pending = {
    code: 'MUCM', name: 'Manipal University College Malaysia',
    portal: 'Awaiting verification', aliases: 'Manipal Malaysia Melaka MMMC student.manipal.edu.my'
  };

  function sites() {
    return [MoodleSites.primary, ...MoodleSites.optional].filter(Boolean).map(origin => {
      const host = new URL(origin).hostname;
      const [code, name, portal, path = '/', aliases = ''] = labels[host] || ['LMS', host, 'Moodle'];
      return { origin, host, code, name, portal, aliases, home: origin + path };
    });
  }

  function search(entries, query) {
    const input = query.toLowerCase().trim();
    if (input.startsWith('https://')) {
      // A pasted course link may contain private parameters. Only match its host.
      const url = MoodleSites.detect(input);
      return url ? entries.filter(entry => entry.origin === url.origin) : [];
    }
    // A full hostname must not also match a sibling such as ewble-kpr.
    const byHost = entries.find(entry => entry.host === input);
    if (byHost) return [byHost];
    const exact = entries.filter(entry => entry.code.toLowerCase() === input);
    if (exact.length && !['mahsa', 'ukm'].includes(input)) return exact;
    const terms = input.split(/\s+/);
    const matches = entries.filter(({ code, name, portal, host, aliases }) => {
      const keywords = [code, name, portal, host, aliases].join(' ').toLowerCase();
      return terms.every(term => keywords.includes(term));
    });
    return [...exact, ...matches.filter(entry => !exact.includes(entry))];
  }

  function mount(root, scan) {
    const get = id => root.querySelector('#' + id);
    const field = get('portal');
    const menu = get('site-menu');
    const choice = get('site-choice');
    const options = get('portal-list');
    const note = get('access-note');
    const action = get('connect');
    const entries = sites();
    let matches = [];
    let enabled = new Set();
    let selected = null;
    let detected = null;
    let active = -1;
    let revision = 0;

    // Match the search control used in the course view.
    field.before(document.querySelector('.search svg').cloneNode(true));
    choice.append(document.querySelector('.types svg').cloneNode(true));

    function label(entry) {
      const info = document.querySelector('#portal-label').content.firstElementChild.cloneNode(true);
      info.querySelector('.portal-code').textContent = entry.code;
      info.querySelector('strong').textContent = entry.name;
      info.querySelector('.portal-address').textContent = entry.host ? entry.portal + ' · ' + entry.host : entry.portal;
      return info;
    }

    function highlight(index) {
      options.children[active]?.classList.remove('active');
      active = index;
      const item = options.children[index];
      if (!item) {
        field.removeAttribute('aria-activedescendant');
        return;
      }
      item.classList.add('active');
      field.setAttribute('aria-activedescendant', item.id);
      item.scrollIntoView({ block: 'nearest' });
    }

    function render() {
      matches = search(entries, field.value);
      get('clear-portal').hidden = !field.value;
      const showPending = search([pending], field.value).length > 0;
      get('portal-missing').hidden = matches.length !== 0 || showPending;
      const count = matches.length + (matches.length === 1 ? ' site' : ' sites');
      get('site-count').textContent = showPending ? (matches.length ? count + ' · ' : '') + '1 pending' : count;
      note.hidden = matches.length > 0 || !showPending;
      note.textContent = note.hidden ? '' : 'Site access is disabled until we verify the Moodle address.';
      options.replaceChildren(...matches.map((entry, index) => {
        const item = document.createElement('div');
        item.id = 'portal-option-' + index;
        item.setAttribute('role', 'option');
        item.setAttribute('aria-selected', String(entry === selected));
        item.append(label(entry));
        if (enabled.has(entry.origin) || entry === detected) {
          const status = document.createElement('span');
          status.className = 'portal-status';
          status.textContent = enabled.has(entry.origin) ? 'Enabled' : 'Detected';
          item.append(status);
        }
        item.onmousedown = event => event.preventDefault();
        item.onclick = () => choose(entry);
        return item;
      }));
      if (showPending) {
        const row = document.createElement('div');
        row.setAttribute('role', 'option');
        row.setAttribute('aria-disabled', 'true');
        row.append(label(pending));
        options.append(row);
      }
      options.scrollTop = 0;
      highlight(field.value.trim() && matches.length ? 0 : matches.indexOf(selected));
    }

    function expand(focus = true) {
      get('site-title').textContent = 'Choose a learning site';
      get('return-site').hidden = !selected;
      choice.hidden = action.hidden = true;
      menu.hidden = false;
      field.setAttribute('aria-expanded', 'true');
      field.value = '';
      render();
      if (focus) field.focus();
    }

    function choose(entry, focus = true) {
      selected = entry;
      note.hidden = false;
      const allowed = enabled.has(entry.origin);
      const storage = MoodleSites.permissions(entry.origin).origins[1];
      menu.hidden = true;
      get('return-site').hidden = true;
      field.setAttribute('aria-expanded', 'false');
      field.removeAttribute('aria-activedescendant');
      choice.hidden = action.hidden = false;
      get('site-title').textContent = entry === detected ? 'Learning site detected' : 'Selected site';
      get('site-count').textContent = allowed ? 'Enabled' : '';
      get('chosen-site').replaceChildren(label(entry));
      action.textContent = allowed ? 'Open ' + entry.portal : 'Allow site';
      if (entry.origin === MoodleSites.kolektif) {
        note.textContent = allowed ? 'Open a lesson and expand its paperclip menu.' :
          'Prepare visible lesson attachments locally. File host access is separate.';
      } else if (entry.code === 'UPM') {
        note.textContent = 'Only learninghub.upm.edu.my is supported.';
      } else if (allowed) {
        note.textContent = 'Open a course, then click the extension.';
      } else if (storage) {
        note.textContent = 'QMplus also needs access to ' + new URL(storage).hostname + ' for course files.';
      } else {
        note.textContent = 'Allow course access and file downloads on this site.';
      }
      if (!allowed && entry.origin !== MoodleSites.kolektif) {
        note.textContent += ' My courses preloads by default. This site may log visits. Turn it off in Assignments.';
      }
      if (focus) choice.focus({ preventScroll: true });
    }

    choice.onclick = () => expand();
    get('return-site').onclick = () => choose(selected);
    field.oninput = render;
    get('clear-portal').onclick = () => {
      field.value = '';
      field.focus();
      render();
    };
    field.onkeydown = event => {
      if (event.isComposing) return;
      if (event.key === 'Escape') {
        if (field.value) get('clear-portal').click();
        else if (selected) choose(selected);
        else return;
      } else if (event.key === 'Enter' && matches[active]) {
        choose(matches[active]);
      } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        if (matches.length) {
          const step = event.key === 'ArrowDown' ? 1 : -1;
          const next = active < 0 && step < 0 ? matches.length - 1 : active + step;
          highlight(Math.max(0, Math.min(matches.length - 1, next)));
        }
      } else return;
      event.preventDefault();
      event.stopPropagation();
    };

    action.onclick = async () => {
      if (!selected || action.disabled) return;
      const entry = selected;
      const current = revision;
      action.disabled = choice.disabled = true;
      try {
        if (enabled.has(entry.origin)) {
          await chrome.tabs.create({ url: entry.home });
          return;
        }
        if (!MoodleSites.optional.includes(entry.origin)) {
          note.textContent = 'Review access to this site in your browser’s extension settings.';
          return;
        }
        // Keep the browser prompt tied directly to the user's button click.
        const approved = await chrome.permissions.request(MoodleSites.permissions(entry.origin));
        if (current !== revision) return;
        if (!approved) {
          note.textContent = 'Site access declined. No course scan started.';
        } else if (entry === detected) {
          await scan();
        } else {
          enabled.add(entry.origin);
          choose(entry, false);
        }
      } catch {
        if (current === revision) note.textContent = 'Check site access in your browser’s extension settings and try again.';
      } finally {
        action.disabled = choice.disabled = false;
      }
    };

    return async function present(origin) {
      const current = ++revision;
      const grants = await chrome.permissions.getAll();
      if (revision !== current) return;
      enabled = new Set(entries.filter(entry =>
        MoodleSites.permissions(entry.origin).origins.every(pattern => grants.origins?.includes(pattern))
      ).map(entry => entry.origin));
      selected = detected = entries.find(entry => entry.origin === origin) || null;
      if (detected) choose(detected, false);
      else expand(false);
    };
  }

  return { sites, search, mount };
})();

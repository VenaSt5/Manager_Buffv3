// --- ВСТАВЬТЕ СЮДА ВАШИ ДАННЫЕ ИЗ SUPABASE ---
const SUPABASE_URL = "https://bmehaloqprmtefkgnfuc.supabase.co"; 
const SUPABASE_ANON_KEY = "sb_publishable_UArJchwbpqLyrET9014KDQ_oGjg6G2l";
// ---------------------------------------------

const db = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

let playersList = [];
let currentFilter = "Все";
let editingRowId = null;
let notifiedPlayers = {}; // Храним, кому уже показали уведомление
let isInitialLoad = true;

window.addEventListener('beforeunload', () => {
    localStorage.setItem('scrollPosition', window.scrollY);
});

function getTodayStr() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

async function init() {
    // --- ПРОВЕРКА СОХРАНЕННОЙ ВКЛАДКИ ---
    const savedTab = localStorage.getItem('currentTab') || 'manager';
    switchTab(savedTab); // Восстанавливаем вкладку при загрузке

    const dateInput = document.getElementById('add-date');
    if (dateInput) {
        const todayStr = getTodayStr();
        dateInput.value = todayStr;
        dateInput.max = todayStr;
    }
    toggleTimeInput();

    // Восстанавливаем сохраненный фильтр типа
    const savedFilter = localStorage.getItem('queueFilter') || 'Все';
    const filterRadio = document.querySelector(`input[name="filter-type"][value="${savedFilter}"]`);
    if (filterRadio) {
        filterRadio.checked = true;
        currentFilter = savedFilter;
    }
    
    document.body.style.visibility = 'visible'; // показываем страницу

    await refreshUI();

    // Если при загрузке открыта вкладка статистики или союзников — догружаем
    if (savedTab === 'stats') loadStats();
    if (savedTab === 'alliance') loadAlliance();
    
    document.getElementById('add-form').addEventListener('submit', addQueueItem);
    
    const searchInput = document.getElementById('player-search');
    const dropdown = document.getElementById('player-dropdown');
    const hiddenInput = document.getElementById('selected-player-value');
    
    searchInput.addEventListener('focus', () => {
        renderDropdown(playersList);
    });

    searchInput.addEventListener('input', (e) => {
        const val = e.target.value.toLowerCase();
        hiddenInput.value = "";
        
        const filtered = playersList.filter(p => p.toLowerCase().includes(val));
        renderDropdown(filtered);
    });

    // --- Навигация стрелками в списке игроков ---
    let playerDropdownIndex = -1;
    searchInput.addEventListener('keydown', (e) => {
        if (!dropdown.classList.contains('active')) return;
        const items = dropdown.querySelectorAll('.dropdown-item');
        if (!items.length) return;

        if (e.key === 'ArrowDown') {
            e.preventDefault();
            playerDropdownIndex = (playerDropdownIndex + 1) % items.length;
            items.forEach((el, i) => el.classList.toggle('highlighted', i === playerDropdownIndex));
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            playerDropdownIndex = (playerDropdownIndex - 1 + items.length) % items.length;
            items.forEach((el, i) => el.classList.toggle('highlighted', i === playerDropdownIndex));
        } else if (e.key === 'Enter') {
            e.preventDefault();
            if (playerDropdownIndex >= 0 && items[playerDropdownIndex]) {
                items[playerDropdownIndex].click();
                playerDropdownIndex = -1;
            }
        }
    });
    
    function renderDropdown(list) {
        playerDropdownIndex = -1; // <-- сброс при новом рендере
        if (list.length === 0) {
            dropdown.innerHTML = '<div class="dropdown-item" style="color:#999; cursor:default;">Ничего не найдено</div>';
        } else {
            dropdown.innerHTML = list.map(p => `<div class="dropdown-item" onclick="selectPlayer('${p.replace(/'/g, "\\'")}')">${p}</div>`).join('');
        }
        dropdown.classList.add('active');
    }
    
    document.addEventListener('click', (e) => {
        // Закрываем главный список
        if (e.target !== searchInput && !dropdown.contains(e.target)) {
            dropdown.classList.remove('active');
        }
        
        // Закрываем списки в карточках
        if (!e.target.classList.contains('sender-input') && !e.target.closest('.sender-dropdown')) {
            document.querySelectorAll('.sender-dropdown').forEach(el => el.classList.remove('active'));
        }
    });

    document.querySelectorAll('input[name="filter-type"]').forEach(radio => {
        radio.addEventListener('change', (e) => {
            currentFilter = e.target.value;
            localStorage.setItem('queueFilter', currentFilter);
            loadQueue();
        });
    });

    // Восстанавливаем позицию скролла
    const savedScroll = localStorage.getItem('scrollPosition');
    if (savedScroll) {
        window.scrollTo(0, parseInt(savedScroll));
    }
    
    isInitialLoad = false;
}

window.selectPlayer = function(name) {
    document.getElementById('player-search').value = name;
    document.getElementById('selected-player-value').value = name;
    document.getElementById('player-dropdown').classList.remove('active');
};

async function refreshUI() {
    await Promise.all([loadPlayers(), loadQueue(), loadHistory()]);
}

async function loadPlayers() {
    const { data, error } = await db.from('players').select('name').order('name');
    if (error) { console.error("Ошибка загрузки игроков:", error); return; }
    playersList = data.map(p => p.name);
}

async function addQueueItem(e) {
    e.preventDefault();
    const type = document.querySelector('input[name="add-type"]:checked').value;
    const days = parseInt(document.getElementById('add-days').value);
    const playerName = document.getElementById('selected-player-value').value;
    const timeMode = document.querySelector('input[name="time-mode"]:checked').value;

    if (!playerName) {
        alert("Пожалуйста, выберите игрока из выпадающего списка!");
        return;
    }

    let start_date, start_time;

    if (timeMode === 'now') {
        const now = new Date();
        start_date = getTodayStr();
        start_time = now.toTimeString().split(' ')[0];
    } else {
        start_date = document.getElementById('add-date').value;
        start_time = document.getElementById('add-time').value;
        if (!start_date || !start_time) {
            alert("Укажите дату и время старта!");
            return;
        }
    }

    const { data: maxOrderData } = await db.from('queue').select('sort_order').eq('type', type).order('sort_order', { ascending: false }).limit(1);
    const nextOrder = maxOrderData && maxOrderData.length > 0 ? maxOrderData[0].sort_order + 1 : 1;

    const { error } = await db.from('queue').insert([{
        player_name: playerName,
        type: type,
        start_date: start_date,
        start_time: start_time,
        total_days: days,
        sort_order: nextOrder
    }]);

    if (error) {
        alert("Ошибка добавления: " + error.message);
    } else {
        document.getElementById('add-form').reset();
        document.querySelector('input[name="time-mode"][value="now"]').checked = true;
        toggleTimeInput();
        document.getElementById('player-search').value = "";
        document.getElementById('selected-player-value').value = "";
        
        await logHistory(`Добавлен(а) ${playerName} (${type}) на ${days} дн.`);
        await refreshUI();
    }
}

async function loadQueue() {
    let query = db.from('queue').select('*').order('sort_order', { ascending: true });
    const { data, error } = await query;
    if (error) { console.error("Ошибка загрузки очереди:", error); return; }

    const sectionStroyka = document.getElementById('queue-stroyka');
    const sectionIssledovanie = document.getElementById('queue-issledovanie');
    
    if (currentFilter === "Стройка") {
        sectionStroyka.style.display = 'block';
        sectionIssledovanie.style.display = 'none';
    } else if (currentFilter === "Исследования") {
        sectionStroyka.style.display = 'none';
        sectionIssledovanie.style.display = 'block';
    } else {
        sectionStroyka.style.display = 'block';
        sectionIssledovanie.style.display = 'block';
    }

    const listStroyka = sectionStroyka.querySelector('.queue-list');
    const listIssledovanie = sectionIssledovanie.querySelector('.queue-list');
    
    listStroyka.innerHTML = '';
    listIssledovanie.innerHTML = '';

    let hasStroyka = false;
    let hasIssledovanie = false;
    let stroykaCount = 0;
    let issledovanieCount = 0;

    data.forEach(row => {
        let num = 0;
        if (row.type === "Стройка") {
            stroykaCount++;
            num = stroykaCount;
        } else {
            issledovanieCount++;
            num = issledovanieCount;
        }
        
        const card = createCard(row, num); // <--- ИСПРАВЛЕНО: передаем num
        if (row.type === "Стройка") {
            listStroyka.appendChild(card);
            hasStroyka = true;
        } else if (row.type === "Исследование") {
            listIssledovanie.appendChild(card);
            hasIssledovanie = true;
        }
    });

    if (!hasStroyka) listStroyka.innerHTML = '<p class="empty-text">Нет активных строек.</p>';
    if (!hasIssledovanie) listIssledovanie.innerHTML = '<p class="empty-text">Нет активных исследований.</p>';
    
    // Запускаем анимацию заполнения прогресс-баров
    setTimeout(() => {
        document.querySelectorAll('progress[data-target]').forEach(bar => {
            const target = bar.getAttribute('data-target');
            if (target) bar.value = parseFloat(target);
        });
    }, 100);
    
    initDragAndDrop();
}

function createCard(row, num) {
    const div = document.createElement('div');
    div.className = 'player-card';
    div.setAttribute('draggable', 'true');
    div.setAttribute('data-id', row.id);

    if (editingRowId === row.id) {
        const todayStr = getTodayStr();
        div.innerHTML = `
            <div class="edit-row">
                <input type="text" id="edit-name-${row.id}" class="edit-input" value="${row.player_name}" placeholder="Ник">
            </div>
            <div class="edit-row">
                <input type="date" id="edit-date-${row.id}" class="edit-input" value="${row.start_date}" max="${todayStr}">
                <input type="time" id="edit-time-${row.id}" class="edit-input" value="${row.start_time || '00:00'}">
                <input type="number" id="edit-days-${row.id}" class="edit-input" value="${row.total_days}" min="1">
            </div>
            <div class="edit-row" style="justify-content: flex-end; margin-top: 6px;">
                <button class="btn-cancel" onclick="cancelEdit()">Отмена</button>
                <button class="btn-save" onclick="saveEdit(${row.id})">Сохранить</button>
            </div>
        `;
        return div;
    }

    const startDateTimeStr = `${row.start_date}T${row.start_time || '00:00:00'}`;
    const startDate = new Date(startDateTimeStr);
    const today = new Date();
    
    let diffMs = today - startDate;
    if (diffMs < 0) diffMs = 0;
    
    let passedDays = diffMs / (1000 * 60 * 60 * 24);
    if (passedDays < 0) passedDays = 0;

    const b5 = row.buff_5 || 0;
    const b10 = row.buff_10 || 0;
    const b15 = row.buff_15 || 0;
    
    let rem = Math.max(0, row.total_days - passedDays);
    rem = rem * Math.pow(0.95, b5) * Math.pow(0.90, b10) * Math.pow(0.85, b15);
    rem = Math.round(rem * 100) / 100;

    // --- ПРОВЕРКА ДЛЯ УВЕДОМЛЕНИЯ ---
    if (rem < 11 && rem > 0) {
        const key = `${row.player_name}_${row.type}`;
        const now = Date.now();
        
        // Показываем уведомление, если не показывали за последний час
        if (!notifiedPlayers[key] || (now - notifiedPlayers[key] > 3600000)) {
            notifiedPlayers[key] = now;
            showFinishNotification(row.player_name, row.type, rem);
        }
    }

    // Сколько всего 15% нужно, чтобы дойти до 10.99
    let needTotal = 0;
    if (row.total_days > 10.99) {
        needTotal = Math.ceil(Math.log(10.99 / row.total_days) / Math.log(0.85));
        if (needTotal < 0) needTotal = 0;
    }
    const doneBuffs = (row.buff_5 || 0) + (row.buff_10 || 0) + (row.buff_15 || 0);
    // или const doneBuffs = row.buff_15 || 0; если считать только 15%

    let statusText = "В работе";
    let statusClass = "status-Вработе";
    if (rem < 10.99) {
        statusText = "Закончено";
        statusClass = "status-Закончено";
    } else if (b5 > 0 || b10 > 0 || b15 > 0) {
        statusText = "Ускорено";
        statusClass = "status-Ускорено";
    }

    const progressVal = Math.max(0, Math.min(100, (rem / row.total_days) * 100));
    const currentWho = row.sender_5 || row.sender_10 || row.sender_15 || "";

    const checkboxHtml = selectMode
        ? `<input type="checkbox" class="card-checkbox" onchange="toggleSelect('${row.id}', this.checked)" ${selectedIds.has(row.id) ? 'checked' : ''}>`
        : '';

    div.innerHTML = `
        <div class="player-header">
            <div class="player-info-group">
                <h3 onclick="copyNick('${row.player_name.replace(/'/g, "\\'")}')" style="cursor: pointer;" title="Нажмите, чтобы скопировать ник">
                    ${checkboxHtml}
                    <span class="queue-number">${num}</span> ${row.player_name}
                </h3>
                <span class="player-date-inline">${row.start_date.split('-').reverse().join('.')}</span>
                <span class="status-badge ${statusClass}" id="status-${row.id}">${statusText}</span>
            </div>
            <div>
                <button class="action-btn" onclick="startEdit(${row.id})" title="Редактировать">✏️</button>
                <button class="action-btn" onclick="clearBuffs(${row.id}, '${row.player_name.replace(/'/g, "\\'")}')" title="Очистить все бафы">🧹</button>
                <button class="action-btn" onclick="deleteRow(${row.id}, '${row.player_name.replace(/'/g, "\\'")}')" title="Удалить">🗑️</button>
            </div>
        </div>
        
        <div class="progress-container">
            <span class="progress-text" id="rem-text-${row.id}">${rem}/${row.total_days} дн.</span>
            <progress id="progress-${row.id}" value="0" max="100" data-target="${progressVal}"></progress>
            <span class="buff-progress" id="buff-progress-${row.id}">${doneBuffs}/${needTotal}</span>
        </div>

        <div class="buff-row">
            ${createBuffGroup('5', b5, row.id)}
            ${createBuffGroup('10', b10, row.id)}
            ${createBuffGroup('15', b15, row.id)}
            
            <div class="sender-wrapper">
                <input type="text" class="sender-input" id="sender-search-${row.id}" value="${currentWho}" placeholder="Кто скинул" autocomplete="off" 
                    onfocus="openSenderDropdown(${row.id}, ${b5}, ${b10}, ${b15})" 
                    oninput="filterSenderDropdown(this.value, ${row.id})">
                <button class="clear-btn" onclick="clearSender(${row.id})">X</button>
                <div id="sender-dropdown-${row.id}" class="sender-dropdown dropdown-list"></div>
            </div>
    `;

    return div;
}

function createBuffGroup(percent, count, rowId) {
    return `
        <div class="buff-btn-group">
            <button id="buff-${percent}-${rowId}" onclick="applyBuff(${rowId}, '${percent}', 1)">${percent}% - ${count}</button>
            <button class="minus" onclick="applyBuff(${rowId}, '${percent}', -1)">-</button>
        </div>
    `;
}

async function applyBuff(rowId, percent, delta) {
    const { data: row, error: fetchErr } = await db.from('queue').select('*').eq('id', rowId).single();
    if (fetchErr || !row) return;

    const colBuff = `buff_${percent}`;
    const currentVal = row[colBuff] || 0;
    if (delta < 0 && currentVal <= 0) return;

    let currentWho = row.sender_5 || row.sender_10 || row.sender_15 || "";
    if (!currentWho) {
        const senderInput = document.getElementById(`sender-search-${rowId}`);
        if (senderInput) currentWho = senderInput.value.trim();
    }

    // 1. Обновляем получателя (баф + отправитель одним update)
    const updatedRow = { ...row, [colBuff]: currentVal + delta };
    if (currentWho && delta > 0) {
        updatedRow.sender_5 = currentWho;
        updatedRow.sender_10 = currentWho;
        updatedRow.sender_15 = currentWho;
    }

    await db.from('queue').update({
        [colBuff]: currentVal + delta,
        ...(currentWho && delta > 0 ? { sender_5: currentWho, sender_10: currentWho, sender_15: currentWho } : {})
    }).eq('id', rowId);

    // 2. Другие задачи этого игрока (того же типа)
    const { data: otherData } = await db.from('queue').select('*')
        .eq('player_name', row.player_name).eq('type', row.type).neq('id', rowId);
    const otherRows = otherData || [];

    // 3. Задачи отправителя
    let senderRows = [];
    if (currentWho && currentWho !== row.player_name) {
        const { data: senderData } = await db.from('queue').select('*')
            .eq('player_name', currentWho).eq('type', row.type);
        senderRows = senderData || [];
    }

    // 4. Обновляем всех одним проходом (параллельно)
    const updates = [];
    for (const oRow of otherRows) {
        const oVal = oRow[colBuff] || 0;
        if (delta < 0 && oVal <= 0) continue;
        updates.push(db.from('queue').update({ [colBuff]: oVal + delta }).eq('id', oRow.id));
        oRow[colBuff] = oVal + delta;
    }
    for (const sRow of senderRows) {
        const sVal = sRow[colBuff] || 0;
        if (delta < 0 && sVal <= 0) continue;
        updates.push(db.from('queue').update({ [colBuff]: sVal + delta }).eq('id', sRow.id));
        sRow[colBuff] = sVal + delta;
    }
    await Promise.all(updates);

    // 5. Логирование
    let logMsg = "";
    if (currentWho) {
        if (delta > 0) logMsg = `${row.player_name} получил(а) ${percent}% от ${currentWho} (${row.type})`;
        else logMsg = `${row.player_name} потерял(а) ${percent}% от ${currentWho} (${row.type})`;
    } else {
        if (delta > 0) logMsg = `${row.player_name} получил(а) ${percent}% (${row.type})`;
        else logMsg = `${row.player_name} потерял(а) ${percent}% (${row.type})`;
    }
    await logHistory(logMsg);

    // 6. Обновляем карточки БЕЗ повторных SELECT (передаём обновлённые данные)
    await updateCardStats(rowId, updatedRow);
    for (const oRow of otherRows) await updateCardStats(oRow.id, oRow);
    for (const sRow of senderRows) await updateCardStats(sRow.id, sRow);

    await loadHistory();
}

async function updateCardStats(rowId, rowData = null) {
    let row = rowData;
    if (!row) {
        const { data, error } = await db.from('queue').select('*').eq('id', rowId).single();
        if (error || !data) return;
        row = data;
    }

    const card = document.querySelector(`.player-card[data-id="${rowId}"]`);
    if (!card) return;

    const startDateTimeStr = `${row.start_date}T${row.start_time || '00:00:00'}`;
    const startDate = new Date(startDateTimeStr);
    const today = new Date();
    let diffMs = today - startDate;
    if (diffMs < 0) diffMs = 0;
    let passedDays = diffMs / (1000 * 60 * 60 * 24);

    const b5 = row.buff_5 || 0;
    const b10 = row.buff_10 || 0;
    const b15 = row.buff_15 || 0;

    let rem = Math.max(0, row.total_days - passedDays);
    rem = rem * Math.pow(0.95, b5) * Math.pow(0.90, b10) * Math.pow(0.85, b15);
    rem = Math.round(rem * 100) / 100;

    let statusText = "В работе";
    let statusClass = "status-Вработе";
    if (rem < 10.99) {
        statusText = "Закончено";
        statusClass = "status-Закончено";
    } else if (b5 > 0 || b10 > 0 || b15 > 0) {
        statusText = "Ускорено";
        statusClass = "status-Ускорено";
    }

    const progressVal = Math.max(0, Math.min(100, (rem / row.total_days) * 100));

    const remTextEl = card.querySelector(`#rem-text-${rowId}`);
    const progressEl = card.querySelector(`#progress-${rowId}`);
    const statusEl = card.querySelector(`#status-${rowId}`);

    if (remTextEl) remTextEl.textContent = `${rem}/${row.total_days} дн.`;
    if (progressEl) progressEl.value = progressVal;
    if (statusEl) {
        statusEl.textContent = statusText;
        statusEl.className = `status-badge ${statusClass}`;
    }

    const buff5El = card.querySelector(`#buff-5-${rowId}`);
    const buff10El = card.querySelector(`#buff-10-${rowId}`);
    const buff15El = card.querySelector(`#buff-15-${rowId}`);
    if (buff5El) buff5El.textContent = `5% - ${b5}`;
    if (buff10El) buff10El.textContent = `10% - ${b10}`;
    if (buff15El) buff15El.textContent = `15% - ${b15}`;

    const buffProgEl = card.querySelector(`#buff-progress-${rowId}`);
    if (buffProgEl) {
        const doneBuffs = b5 + b10 + b15;
        let needTotal = 0;
        if (row.total_days > 10.99) {
            needTotal = Math.ceil(Math.log(10.99 / row.total_days) / Math.log(0.85));
            if (needTotal < 0) needTotal = 0;
        }
        buffProgEl.textContent = `${doneBuffs}/${needTotal}`;
    }

    const senderInput = card.querySelector(`#sender-search-${rowId}`);
    if (senderInput) {
        const currentWho = row.sender_5 || row.sender_10 || row.sender_15 || "";
        if (document.activeElement !== senderInput) {
            senderInput.value = currentWho;
        }
    }
}

async function updateSender(rowId, newWho, b5, b10, b15) {
    const updateData = {
        sender_5: newWho || null,
        sender_10: newWho || null,
        sender_15: newWho || null
    };
    
    await db.from('queue').update(updateData).eq('id', rowId);
    await updateCardStats(rowId);
}

async function clearSender(rowId) {
    await db.from('queue').update({ sender_5: null, sender_10: null, sender_15: null }).eq('id', rowId);
    await updateCardStats(rowId);

}

window.startEdit = function(rowId) {
    editingRowId = rowId;
    loadQueue();
};

window.cancelEdit = function() {
    editingRowId = null;
    loadQueue();
};

window.saveEdit = async function(rowId) {
    const newName = document.getElementById(`edit-name-${rowId}`).value.trim();
    const newDate = document.getElementById(`edit-date-${rowId}`).value;
    const newTime = document.getElementById(`edit-time-${rowId}`).value;
    const newDays = parseInt(document.getElementById(`edit-days-${rowId}`).value);

    if (!newName || !newDate || !newDays) {
        alert("Заполните все поля!");
        return;
    }

    const { data: oldRow } = await db.from('queue').select('player_name').eq('id', rowId).single();
    const oldName = oldRow ? oldRow.player_name : "Неизвестно";

    const { error } = await db.from('queue').update({
        player_name: newName,
        start_date: newDate,
        start_time: newTime,
        total_days: newDays
    }).eq('id', rowId);

    if (error) {
        alert("Ошибка при сохранении: " + error.message);
    } else {
        editingRowId = null;
        let logMsg = `Изменен(а) ${oldName}`;
        if (oldName !== newName) logMsg += ` -> ${newName}`;
        await logHistory(logMsg);
        await loadQueue();
        // await updateCardStats(rowId);
        await loadHistory();
    }
};

window.copyQueue = async function(type) {
    // ИСПРАВЛЕНО: сортируем по sort_order, чтобы список совпадал с экраном
    let query = db.from('queue').select('*').eq('type', type).order('sort_order', { ascending: true });
    const { data, error } = await query;
    
    if (error) {
        alert("Ошибка при получении списка: " + error.message);
        return;
    }

    if (data.length === 0) {
        alert(`Список "${type}" пуст!`);
        return;
    }

    let text = `${type === 'Стройка' ? 'Стройка' : 'Исследования'}\n\n`;
    
    data.forEach((row, index) => {
        const startDateTimeStr = `${row.start_date}T${row.start_time || '00:00:00'}`;
        const startDate = new Date(startDateTimeStr);
        const today = new Date();
        
        let diffMs = today - startDate;
        if (diffMs < 0) diffMs = 0;
        
        let passedDays = diffMs / (1000 * 60 * 60 * 24);
        
        const b5 = row.buff_5 || 0;
        const b10 = row.buff_10 || 0;
        const b15 = row.buff_15 || 0;
        
        let remDays = Math.max(0, row.total_days - passedDays);
        remDays = remDays * Math.pow(0.95, b5) * Math.pow(0.90, b10) * Math.pow(0.85, b15);
        
        const fullDays = Math.floor(remDays);
        const remainingHours = Math.round((remDays - fullDays) * 24);
        
        let finalDays = fullDays;
        let finalHours = remainingHours;
        if (finalHours === 24) { finalDays += 1; finalHours = 0; }
        
        let timeStr = "";
        if (finalDays > 0) timeStr += `${finalDays}дн. `;
        if (finalHours > 0 || finalDays === 0) timeStr += `${finalHours}ч.`;
        
        text += `${index + 1}. ${row.player_name} — ${timeStr.trim()}\n`;
    });

    try {
        await navigator.clipboard.writeText(text);
        showToast("Текст скопирован! Можно вставлять в чат.");
    } catch (err) {
        prompt("Браузер не смог скопировать автоматически. Скопируйте вручную:", text);
    }
};

function showToast(message) {
    const toast = document.createElement('div');
    toast.textContent = message;
    toast.style.position = 'fixed';
    toast.style.bottom = '20px';
    toast.style.left = '50%';
    toast.style.transform = 'translateX(-50%)';
    toast.style.background = '#333';
    toast.style.color = '#fff';
    toast.style.padding = '10px 20px';
    toast.style.borderRadius = '8px';
    toast.style.zIndex = '1000';
    toast.style.fontSize = '0.9rem';
    toast.style.opacity = '0';
    toast.style.transition = 'opacity 0.3s';
    document.body.appendChild(toast);
    
    setTimeout(() => toast.style.opacity = '1', 10);
    setTimeout(() => {
        toast.style.opacity = '0';
        setTimeout(() => document.body.removeChild(toast), 300);
    }, 2500);
}

async function deleteRow(rowId, playerName) {
    await db.from('queue').delete().eq('id', rowId);
    await logHistory(`Удален(а) ${playerName}`);
    await refreshUI();
}

async function logHistory(event) {
    const { error } = await db.from('history').insert([{ event: event }]);
    if (error) console.error("Ошибка записи в историю:", error);
}

async function loadHistory() {
    const { data, error } = await db.from('history').select('*').order('id', { ascending: false }).limit(100);
    if (error) { console.error("Ошибка истории:", error); return; }
    
    const list = document.getElementById('history-list');
    if (!data || data.length === 0) {
        list.innerHTML = '<p class="empty-text">История пуста.</p>';
        return;
    }
    
    list.innerHTML = data.map(h => {
        let rawDate = h.created_at;
        if (rawDate && !rawDate.endsWith('Z') && !rawDate.includes('+')) {
            rawDate += 'Z';
        }
        const dateObj = new Date(rawDate);
        
        const optionsDate = { timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit', year: 'numeric' };
        const optionsTime = { timeZone: 'Europe/Moscow', hour: '2-digit', minute: '2-digit', second: '2-digit' };
        
        let dateString, timeString;
        try {
            dateString = dateObj.toLocaleDateString('ru-RU', optionsDate);
            timeString = dateObj.toLocaleTimeString('ru-RU', optionsTime);
        } catch (e) {
            const mskDate = new Date(dateObj.getTime() + (3 * 60 * 60 * 1000));
            dateString = mskDate.toLocaleDateString('ru-RU');
            timeString = mskDate.toLocaleTimeString('ru-RU', { hour12: false });
        }
        
        return `<p><span style="color:#9ca3af; font-size:0.75rem;">[${dateString} ${timeString}]</span> ${h.event}</p>`;
    }).join('');
}

// --- ЛОГИКА ВЫПАДАЮЩЕГО СПИСКА "КТО СКИНУЛ" ---

window.openSenderDropdown = function(rowId, b5, b10, b15) {
    // Закрываем все другие открытые списки
    document.querySelectorAll('.sender-dropdown').forEach(el => el.classList.remove('active'));
    
    const dropdown = document.getElementById(`sender-dropdown-${rowId}`);
    // const input = document.getElementById(`sender-search-${rowId}`);
    
    // Если в поле уже введено имя, сбрасываем его при фокусе для удобства поиска
    // if (input.value) {
       // input.value = "";
    //}
    
    renderSenderList(playersList, rowId, b5, b10, b15);
};

window.filterSenderDropdown = function(val, rowId) {
    const dropdown = document.getElementById(`sender-dropdown-${rowId}`);
    if (!dropdown) return;
    
    // Достаем b5, b10, b15 из атрибутов onfocus (немного костыльно, но работает)
    const onfocusStr = document.getElementById(`sender-search-${rowId}`).getAttribute('onfocus');
    const match = onfocusStr.match(/openSenderDropdown\((\d+),\s*(\d+),\s*(\d+),\s*(\d+)\)/);
    
    let b5 = 0, b10 = 0, b15 = 0;
    if (match) {
        b5 = match[2]; b10 = match[3]; b15 = match[4];
    }

    const lowerVal = val.toLowerCase();
    const filtered = playersList.filter(p => p.toLowerCase().includes(lowerVal));
    renderSenderList(filtered, rowId, b5, b10, b15);
};

function renderSenderList(list, rowId, b5, b10, b15) {
    const dropdown = document.getElementById(`sender-dropdown-${rowId}`);
    
    // Добавляем пункт для очистки
    let html = "";
    
    if (list.length === 0) {
        html += '<div class="dropdown-item" style="color:#999; cursor:default;">Ничего не найдено</div>';
    } else {
        html += list.map(p => `<div class="dropdown-item" onclick="selectSender(${rowId}, '${p.replace(/'/g, "\\'")}', ${b5}, ${b10}, ${b15})">${p}</div>`).join('');
    }
    
    dropdown.innerHTML = html;
    dropdown.classList.add('active');
}

window.selectSender = function(rowId, name, b5, b10, b15) {
    document.getElementById(`sender-search-${rowId}`).value = name;
    document.getElementById(`sender-dropdown-${rowId}`).classList.remove('active');
    
    // Вызываем вашу старую функцию обновления
    updateSender(rowId, name, b5, b10, b15);
};

// --- ЛОГИКА DRAG & DROP ---
function initDragAndDrop() {
    const cards = document.querySelectorAll('.player-card');
    let draggedCard = null;

    cards.forEach(card => {
        card.addEventListener('dragstart', (e) => {
            draggedCard = card;
            card.classList.add('dragging');
            e.dataTransfer.effectAllowed = 'move';
        });

        card.addEventListener('dragend', () => {
            card.classList.remove('dragging');
            document.querySelectorAll('.player-card').forEach(c => c.classList.remove('drag-over'));
            draggedCard = null;
        });

        card.addEventListener('dragover', (e) => {
            e.preventDefault(); 
            e.dataTransfer.dropEffect = 'move';
            if (card !== draggedCard) {
                card.classList.add('drag-over');
            }
        });

        card.addEventListener('dragleave', () => {
            card.classList.remove('drag-over');
        });

        card.addEventListener('drop', async (e) => {
            e.preventDefault();
            card.classList.remove('drag-over');

            if (draggedCard && draggedCard.parentNode === card.parentNode) {
                const allCards = Array.from(draggedCard.parentNode.children);
                const draggedIndex = allCards.indexOf(draggedCard);
                const targetIndex = allCards.indexOf(card);

                if (draggedIndex < targetIndex) {
                    card.parentNode.insertBefore(draggedCard, card.nextSibling);
                } else {
                    card.parentNode.insertBefore(draggedCard, card);
                }

                await saveNewOrder(draggedCard.parentNode);
            }
        });
    });
}

async function saveNewOrder(container) {
    const cards = container.querySelectorAll('.player-card');
    const updates = [];

    cards.forEach((card, index) => {
        const editBtn = card.querySelector('.action-btn');
        if (editBtn) {
            const match = editBtn.getAttribute('onclick').match(/startEdit\((\d+)\)/);
            if (match) {
                const id = parseInt(match[1]);
                updates.push({ id: id, sort_order: index + 1 });
            }
        }
    });

    for (let update of updates) {
        await db.from('queue').update({ sort_order: update.sort_order }).eq('id', update.id);
    }
    
    await loadQueue();
}

// Функция переключения вкладок с запоминанием
window.switchTab = function(tabId) {
    const currentActive = document.querySelector('.tab-content.active');
    const targetContent = document.getElementById(`tab-${tabId}`);
    const targetBtn = document.querySelector(`.tab-btn[onclick="switchTab('${tabId}')"]`);

    // Если уже открыта эта вкладка — ничего не делаем
    if (currentActive === targetContent) return;

    // 1. Плавно скрываем текущую вкладку
    if (currentActive) {
        currentActive.style.transition = 'opacity 0.25s ease, transform 0.25s ease';
        currentActive.style.opacity = '0';
        currentActive.style.transform = 'translateY(10px)';
        
        setTimeout(() => {
            currentActive.classList.remove('active');
            currentActive.style.opacity = '';
            currentActive.style.transform = '';
            currentActive.style.transition = '';
        }, 250);
    }

    // 2. Через 100мс показываем новую
    setTimeout(() => {
        document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
        if (targetBtn) targetBtn.classList.add('active');
        
        if (targetContent) {
            targetContent.classList.add('active');
        }
    }, 100);

    // 3. Сохраняем и загружаем данные
    localStorage.setItem('currentTab', tabId);
    
    setTimeout(() => {
        if (isInitialLoad) return; // при первой загрузке данные уже грузит refreshUI
        if (tabId === 'stats') loadStats();
        if (tabId === 'manager') {
            const dateInput = document.getElementById('add-date');
            if (dateInput) {
                const todayStr = getTodayStr();
                dateInput.value = todayStr;
                dateInput.max = todayStr;
            }
            loadQueue();
        }
        if (tabId === 'alliance') loadAlliance();
    }, 150);
};

async function loadStats() {
    try {
        // Загружаем данные из очереди и истории
        const { data: queueData, error: qErr } = await db.from('queue').select('*');
        const { data: historyData, error: hErr } = await db.from('history').select('*');

        if (qErr) throw qErr;
        if (!queueData) queueData = [];

        // --- Блок 1: Очередь ---
        const totalStroyka = queueData.filter(q => q.type === 'Стройка').length;
        const totalIssled = queueData.filter(q => q.type === 'Исследование').length;
        
        document.getElementById('stat-total-queue').textContent = queueData.length;
        document.getElementById('stat-queue-stroyka').textContent = totalStroyka;
        document.getElementById('stat-queue-issled').textContent = totalIssled;

        // --- Блок 2: Статусы ---
        let workCount = 0, buffCount = 0, doneCount = 0;
        
        queueData.forEach(row => {
            const startDate = new Date(`${row.start_date}T${row.start_time || '00:00:00'}`);
            const today = new Date();
            let passedDays = Math.max(0, (today - startDate) / (1000 * 60 * 60 * 24));
            
            const b5 = row.buff_5 || 0, b10 = row.buff_10 || 0, b15 = row.buff_15 || 0;
            let rem = Math.max(0, row.total_days - passedDays);
            rem = rem * Math.pow(0.95, b5) * Math.pow(0.90, b10) * Math.pow(0.85, b15);
            
            if (rem < 10.99) {
                doneCount++;
            } else if (b5 > 0 || b10 > 0 || b15 > 0) {
                buffCount++;
            } else {
                workCount++;
            }
        });

        document.getElementById('stat-status-work').textContent = workCount;
        document.getElementById('stat-status-buff').textContent = buffCount;
        document.getElementById('stat-status-done').textContent = doneCount;

        // --- Блок 3: Активность ---
        if (historyData) {
            document.getElementById('stat-total-history').textContent = historyData.length;
            // Считаем бафы по ключевым словам
            const buffsCount = historyData.filter(h => h.event && h.event.includes('получил')).length;
            document.getElementById('stat-total-buffs').textContent = buffsCount;
        }

        // --- Блок 4: Топ игроков ---
        const counts = {};
        
        if (historyData) {
            historyData.forEach(h => {
                // Проверяем, что это запись о добавлении (содержит "Добавлен")
                if (h.event && h.event.includes('Добавлен')) {
                    // Пытаемся вытащить ник. 
                    // Ищем текст между "Добавлен(а) " и " ("
                    const match = h.event.match(/Добавлен(?:\(а\))?\s+(.+?)\s+\(/);
                    if (match && match[1]) {
                        const name = match[1].trim();
                        counts[name] = (counts[name] || 0) + 1;
                    } else {
                        // Если формат нестандартный, просто попробуем разбить строку
                        const parts = h.event.split(' ');
                        if (parts.length > 1) {
                            // Берем второе слово как ник (если первое "Добавлен(а)")
                            const name = parts[1].trim();
                            counts[name] = (counts[name] || 0) + 1;
                        }
                    }
                }
            });
        }

        const sortedPlayers = Object.entries(counts).sort((a, b) => b[1] - a[1]);

        const topList = document.getElementById('top-recipients-list');
        if (sortedPlayers.length === 0) {
            topList.innerHTML = '<li>Пока нет записей</li>';
        } else {
            topList.innerHTML = sortedPlayers.map(([name, count], index) => {
                let prefix = '';
                if (index === 0) prefix = '🥇 ';
                else if (index === 1) prefix = '🥈 ';
                else if (index === 2) prefix = '🥉 ';
                
                return `<li>${prefix}<strong>${name}</strong> — ${count} раз(а)</li>`;
            }).join('');
        }

    } catch (error) {
        console.error("Ошибка загрузки статистики:", error);
        alert("Не удалось загрузить статистику: " + error.message);
    }
}

// --- УПРАВЛЕНИЕ СОЮЗНИКАМИ ---

// 1. Загрузка таблицы
window.loadAlliance = async function() {
    // Восстанавливаем выбранный режим (Действующие/Ушедшие)
    const savedMode = localStorage.getItem('allianceMode') || 'active';
    const modeRadio = document.querySelector(`input[name="alliance-mode"][value="${savedMode}"]`);
    if (modeRadio) modeRadio.checked = true;

    const mode = document.querySelector('input[name="alliance-mode"]:checked').value;

    localStorage.setItem('allianceMode', mode);

    // Восстанавливаем сохраненные фильтры при загрузке
    const savedSearch = localStorage.getItem('allianceSearch') || '';
    const savedPos = localStorage.getItem('allianceFilterPos') || 'all';
    
    const searchInput = document.getElementById('alliance-search');
    const filterSelect = document.getElementById('alliance-filter-position');
    
    if (searchInput) searchInput.value = savedSearch;
    if (filterSelect) filterSelect.value = savedPos;

    const thead = document.getElementById('alliance-thead');
    const tbody = document.getElementById('alliance-tbody');

    // Показываем загрузку
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center; padding: 20px;">Загрузка...</td></tr>';

    try {
        let data = [];
        if (mode === 'active') {
            const { data: res } = await db.from('alliance').select('*').order('sort_order', { ascending: true });
            data = res || [];
            thead.innerHTML = `<tr><th>Порядок</th><th>Ник</th><th>Позиция</th><th>Электро</th><th>Спец. отряд (%)</th><th>Использование бафов</th><th>Действия</th></tr>`;
        } else {
            const { data: res } = await db.from('departed').select('*').order('id', { ascending: true });
            data = res || [];
            thead.innerHTML = `<tr><th>Порядок</th><th>Ник</th><th>Позиция</th><th>Электро</th><th>Информация об уходе</th><th>Действия</th></tr>`;
        }

        const countEl = document.getElementById('alliance-count');
        const countLabel = document.getElementById('alliance-count-label');
        
        if (countEl) countEl.textContent = data.length;
        if (countLabel) {
            countLabel.textContent = (mode === 'active') ? 'союзников' : 'ушедших';
        }

        tbody.innerHTML = '';
        if (data.length === 0) {
            tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;">Нет данных</td></tr>`;
            return;
        }

        data.forEach(row => {
            const tr = document.createElement('tr');
            if (mode === 'active') {
                tr.innerHTML = `
                    <td><strong>${row.sort_order || '-'}</strong></td>
                    <td><strong onclick="copyNick('${row.name.replace(/'/g, "\\'")}')" style="cursor: pointer;" title="Нажмите, чтобы скопировать ник">${row.name}</strong></td>
                    <td><span class="badge status-Вработе">${row.position || '-'}</span></td>
                    <td>${row.electro_level || '-'}</td>
                    <td>${row.special_forces || 0}%</td>
                    <td>${row.buffs_usage || '-'}</td>
                    <td class="table-actions">
                        <button onclick="openEditModal(${row.id}, 'alliance')">✏️</button>
                        <button onclick="deleteAllianceMember(${row.id}, 'alliance', '${row.name.replace(/'/g, "\\'")}')">🗑️</button>
                    </td>
                `;
            } else {
                tr.innerHTML = `
                    <td><strong>${row.sort_order || '-'}</strong></td>
                    <td><strong onclick="copyNick('${row.name.replace(/'/g, "\\'")}')" style="cursor: pointer;" title="Нажмите, чтобы скопировать ник">${row.name}</strong></td>
                    <td><span class="badge status-Ускорено">${row.position || 'R0'}</span></td>
                    <td>${row.electro_level || '-'}</td>
                    <td>${row.departure_info || '-'}</td>
                    <td class="table-actions">
                        <button onclick="openEditModal(${row.id}, 'departed')">✏️</button>
                        <button onclick="deleteAllianceMember(${row.id}, 'departed', '${row.name.replace(/'/g, "\\'")}')">🗑️</button>
                    </td>
                `;
            }
            tbody.appendChild(tr);
        });

        filterAlliance(); // Применяем фильтр после загрузки

    } catch (error) {
        console.error("Ошибка загрузки:", error);
        tbody.innerHTML = `<tr><td colspan="6" style="color:red;">Ошибка: ${error.message}</td></tr>`;
    }

};

// 2. Открытие модалки для добавления
window.openAddModal = function() {
    const mode = document.querySelector('input[name="alliance-mode"]:checked').value;
    document.getElementById('modal-id').value = '';
    document.getElementById('modal-mode').value = mode;
    document.getElementById('modal-title').textContent = mode === 'active' ? 'Добавить союзника' : 'Добавить ушедшего';
    document.getElementById('modal-name').value = '';
    
    // Переключаем блоки
    if (mode === 'active') {
        document.getElementById('active-fields').style.display = 'block';
        document.getElementById('departed-fields').style.display = 'none';
        document.getElementById('modal-position').value = 'R1';
        document.getElementById('modal-electro').value = '';
        document.getElementById('modal-special').value = '0';
        document.getElementById('modal-buffs').value = '';
    } else {
        document.getElementById('active-fields').style.display = 'none';
        document.getElementById('departed-fields').style.display = 'block';
        document.getElementById('departed-electro').value = '';
        document.getElementById('departed-info').value = '';
    }
    
    document.getElementById('alliance-modal').classList.add('active');
};

// 3. Открытие модалки для редактирования
window.openEditModal = async function(id, table) {
    const { data: res, error } = await db.from(table).select('*').eq('id', id).single();
    if (error || !res) { alert("Ошибка загрузки"); return; }

    document.getElementById('modal-id').value = id;
    document.getElementById('modal-mode').value = table;
    document.getElementById('modal-title').textContent = table === 'alliance' ? 'Редактировать' : 'Редактировать ушедшего';
    document.getElementById('modal-name').value = res.name || '';
    
    if (table === 'alliance') {
        // Для действующих
        document.getElementById('active-fields').style.display = 'block';
        document.getElementById('departed-fields').style.display = 'none';
        
        document.getElementById('modal-position').value = res.position || 'R1';
        document.getElementById('modal-electro').value = res.electro_level || '';
        document.getElementById('modal-special').value = res.special_forces || 0;
        document.getElementById('modal-buffs').value = res.buffs_usage || '';
    } else {
        // Для ушедших
        document.getElementById('active-fields').style.display = 'none';
        document.getElementById('departed-fields').style.display = 'block';
        
        document.getElementById('departed-position').value = 'R0'; // Только R0
        document.getElementById('departed-electro').value = res.electro_level || '';
        document.getElementById('departed-info').value = res.departure_info || '';
    }

    document.getElementById('alliance-modal').classList.add('active');
};

// 4. Сохранение (вызывается по Enter или кнопке)
window.saveAllianceMember = async function() {
    const id = document.getElementById('modal-id').value;
    const mode = document.getElementById('modal-mode').value;
    const name = document.getElementById('modal-name').value.trim();
    
    if (!name) { alert("Введите ник!"); return; }

    try {
        if (mode === 'departed') {
            // Берем данные из полей ДЛЯ УШЕДШИХ
            const dataToSave = {
                name: name, 
                position: 'R0', 
                electro_level: document.getElementById('departed-electro').value.trim() || null,
                departure_info: document.getElementById('departed-info').value.trim() || null
            };
            
            if (id) {
                await db.from('departed').update(dataToSave).eq('id', id);
            } else {
                await db.from('departed').insert([dataToSave]);
            }
        } else {
            // Берем данные из полей ДЛЯ ДЕЙСТВУЮЩИХ
            const dataToSave = {
                name: name, 
                position: document.getElementById('modal-position').value,
                electro_level: document.getElementById('modal-electro').value.trim() || null,
                special_forces: parseInt(document.getElementById('modal-special').value) || 0,
                buffs_usage: document.getElementById('modal-buffs').value
            };
            
            if (id) {
                await db.from('alliance').update(dataToSave).eq('id', id);
            } else {
                const { data: maxOrder } = await db.from('alliance').select('sort_order').order('sort_order', { ascending: false }).limit(1);
                let nextOrder = (maxOrder && maxOrder.length > 0 && maxOrder[0].sort_order !== null) ? maxOrder[0].sort_order + 1 : 1;
                dataToSave.sort_order = nextOrder;
                await db.from('alliance').insert([dataToSave]);
            }
        }
        closeAllianceModal();
        showToast("Данные сохранены");
    } catch (error) {
        alert("Ошибка: " + error.message);
    }
};

// 5. Удаление / Перенос
window.deleteAllianceMember = async function(id, table, name = '') {
    if (table === 'alliance') {
        document.getElementById('departure-id').value = id;
        document.getElementById('departure-name').textContent = name;
        document.getElementById('departure-info').value = '';
        document.getElementById('departure-modal').classList.add('active');
    } else {
        document.getElementById('delete-id').value = id;
        document.getElementById('delete-name').textContent = name;
        document.getElementById('delete-modal').classList.add('active');
    }
};

// 6. Вспомогательные функции
window.closeAllianceModal = function() { document.getElementById('alliance-modal').classList.remove('active'); };
window.closeDepartureModal = function() { document.getElementById('departure-modal').classList.remove('active'); };
window.closeDeleteModal = function() { document.getElementById('delete-modal').classList.remove('active'); };

window.confirmDeparture = async function() {
    const id = document.getElementById('departure-id').value;
    const info = document.getElementById('departure-info').value.trim();
    try {
        const { data: member } = await db.from('alliance').select('*').eq('id', id).single();
        if (!member) return;
        await db.from('departed').insert([{ name: member.name, position: 'R0', electro_level: member.electro_level, departure_info: info || null }]);
        await db.from('alliance').delete().eq('id', id);
        closeDepartureModal();
        loadAlliance();
        showToast("Перенесен в ушедшие");
    } catch (error) { alert("Ошибка: " + error.message); }
};

window.confirmDelete = async function() {
    const id = document.getElementById('delete-id').value;
    try {
        await db.from('departed').delete().eq('id', id);
        closeDeleteModal();
        loadAlliance();
        showToast("Удален навсегда");
    } catch (error) { alert("Ошибка: " + error.message); }
};

window.filterAlliance = function() {
    const searchInput = document.getElementById('alliance-search');
    const filterSelect = document.getElementById('alliance-filter-position');
    
    if (!searchInput || !filterSelect) return;

    // СОХРАНЯЕМ ВЫБОР В LOCALSTORAGE
    localStorage.setItem('allianceSearch', searchInput.value);
    localStorage.setItem('allianceFilterPos', filterSelect.value);

    const searchText = searchInput.value.toLowerCase();
    const filterPos = filterSelect.value;

    // Ищем строки в таблице
    const rows = document.querySelectorAll('#alliance-tbody tr');
    
    let visibleCount = 0;

    rows.forEach(row => {
        // Проверяем, что в строке есть ячейки (защита от пустых строк "Нет данных")
        const cells = row.querySelectorAll('td');
        if (cells.length < 3) return; 

        // В Supabase-версии:
        // cells[0] - порядковый номер
        // cells[1] - ник
        // cells[2] - позиция
        // cells[3] - электро
        
        const name = cells[1] ? cells[1].textContent.toLowerCase().trim() : '';
        const position = cells[2] ? cells[2].textContent.trim() : '';

        // Проверяем условия
        const matchSearch = name.includes(searchText);
        const matchPosition = (filterPos === 'all') || (position === filterPos);

        if (matchSearch && matchPosition) {
            row.style.display = ''; // Показываем
            visibleCount++;
        } else {
            row.style.display = 'none'; // Скрываем
        }
    });

    const countEl = document.getElementById('alliance-filter-count');
    if (countEl) countEl.textContent = `Найдено: ${visibleCount}`;
};

window.toggleTheme = function() {
    document.body.classList.toggle('dark-mode');
    const isDark = document.body.classList.contains('dark-mode');
    localStorage.setItem('theme', isDark ? 'dark' : 'light');
    document.getElementById('theme-toggle').textContent = isDark ? '☀️' : '🌙';
};

document.addEventListener('DOMContentLoaded', () => {
    // 1. Обработчик Enter для модального окна союзников
    const modal = document.getElementById('alliance-modal');
    if (modal) {
        modal.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') {
                e.preventDefault();
                saveAllianceMember(); // Ваша функция сохранения
            }
        });
    }

    // 2. Восстановление темы при загрузке
    if (localStorage.getItem('theme') === 'dark') {
        document.body.classList.add('dark-mode');
        const btn = document.getElementById('theme-toggle');
        if (btn) btn.textContent = '☀️';
    }
});

function updateDateTime() {
    const now = new Date();
    const el = document.getElementById('current-datetime');
    
    if (el) {
        // Формат: ДД.ММ.ГГГГ ЧЧ:ММ:СС
        const dateStr = now.toLocaleDateString('ru-RU');
        const timeStr = now.toLocaleTimeString('ru-RU');
        el.textContent = `${dateStr} ${timeStr}`;
    }
}

// Принудительная фиксация виджета при скролле (для мобильных)
// window.addEventListener('scroll', () => {
//    const widget = document.getElementById('top-widgets');
//    if (widget) {
//        widget.style.top = '15px';
//        widget.style.right = '15px';
//    }
// });

// Запускаем обновление каждую секунду
setInterval(updateDateTime, 1000);
updateDateTime(); // И сразу при загрузке

async function exportQueueToExcel() {
    try {
        showToast("Сбор данных для Excel...");
        
        let queueData = [];
        
        // Загрузка данных (Supabase или Firebase)
        if (typeof supabase !== 'undefined') {
            const { data, error } = await db.from('queue').select('*').order('sort_order', { ascending: true });
            if (error) throw error;
            queueData = data;
        } else {
            const snapshot = await db.collection('queue').get();
            queueData = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
            queueData.sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
        }

        if (!queueData || queueData.length === 0) {
            alert("Очередь пуста!");
            return;
        }

        // Подготовка данных
        const stroykaData = [];
        const issledData = [];

        queueData.forEach(row => {
            const startDate = new Date(`${row.start_date}T${row.start_time || '00:00:00'}`);
            const today = new Date();
            let diffMs = Math.max(0, today - startDate);
            let passedDays = diffMs / (1000 * 60 * 60 * 24);
            
            const b5 = row.buff_5 || 0;
            const b10 = row.buff_10 || 0;
            const b15 = row.buff_15 || 0;
            
            let rem = Math.max(0, row.total_days - passedDays);
            rem = rem * Math.pow(0.95, b5) * Math.pow(0.90, b10) * Math.pow(0.85, b15);
            rem = Math.round(rem * 100) / 100;

            const excelRow = [
                row.player_name,
                row.start_date.split('-').reverse().join('.'),
                row.total_days,
                rem,
                row.sender_5 || row.sender_10 || row.sender_15 || " ",
                b5, b10, b15,
                rem < 10.99 ? "Закончено" : ((b5 > 0 || b10 > 0 || b15 > 0) ? "Ускорено" : "В работе")
            ];

            if (row.type === "Стройка") stroykaData.push(excelRow);
            else if (row.type === "Исследование") issledData.push(excelRow);
        });

        // --- СОЗДАНИЕ ЛИСТА ---
        const wb = XLSX.utils.book_new();
        const wsData = []; // Массив строк для Excel

        // 1. Заголовок таблицы
        const headers = ["Игрок", "Дата старта", "Всего дней", "Осталось", "Кто скинул", "5%", "10%", "15%", "Статус"];
        
        // 2. Строка-разделитель "СТРОЙКА"
        wsData.push(["СТРОЙКА"]); 
        wsData.push(headers); // Заголовки колонок
        
        // 3. Данные Стройки
        stroykaData.forEach(row => wsData.push(row));
        
        // 4. Пустая строка для красоты
        wsData.push([]); 
        
        // 5. Строка-разделитель "ИССЛЕДОВАНИЯ"
        wsData.push(["ИССЛЕДОВАНИЯ"]);
        wsData.push(headers); // Заголовки колонок
        
        // 6. Данные Исследований
        issledData.forEach(row => wsData.push(row));

        // Создаем лист из массива
        const ws = XLSX.utils.aoa_to_sheet(wsData);

        // --- НАСТРОЙКА СТИЛЕЙ ---
        const range = XLSX.utils.decode_range(ws['!ref']);
        
        // Вычисляем индексы ключевых строк
        const stroykaStartRow = 0;
        const stroykaHeadersRow = 1;
        const stroykaDataEndRow = 1 + stroykaData.length; // Последняя строка данных стройки
        const emptyRow = stroykaDataEndRow + 1;
        const issledStartRow = emptyRow + 1; // Строка "ИССЛЕДОВАНИЯ"
        const issledHeadersRow = issledStartRow + 1; // Заголовки колонок для исследований

        for (let R = range.s.r; R <= range.e.r; ++R) {
            for (let C = range.s.c; C <= range.e.c; ++C) {
                const cell = ws[XLSX.utils.encode_cell({ r: R, c: C })];
                if (!cell) continue;

                // Базовый стиль для всех ячеек
                cell.s = {
                    font: { name: "Times New Roman", sz: 14 },
                    alignment: { vertical: "center", horizontal: "left" },
                    border: {
                        top: { style: "thin", color: { rgb: "CCCCCC" } },
                        bottom: { style: "thin", color: { rgb: "CCCCCC" } },
                        left: { style: "thin", color: { rgb: "CCCCCC" } },
                        right: { style: "thin", color: { rgb: "CCCCCC" } }
                    }
                };

                // Стиль для "СТРОЙКА" и "ИССЛЕДОВАНИЯ"
                if (R === stroykaStartRow || R === issledStartRow) {
                    cell.s.font.bold = true;
                    cell.s.font.sz = 14;
                    cell.s.alignment.horizontal = "center";
                    cell.s.fill = { fgColor: { rgb: "FCE7F3" } };
                }
                
                // Стиль для заголовков колонок
                if (R === stroykaHeadersRow || R === issledHeadersRow) {
                    cell.s.font.bold = true;
                    cell.s.fill = { fgColor: { rgb: "FBCFE8" } };
                    cell.s.alignment.horizontal = "center";
                }

                // Красим статусы
                if (C === 8) { // Колонка "Статус"
                    if (cell.v === "Закончено") cell.s.fill = { fgColor: { rgb: "F77AB8" } }; // Зеленый
                    if (cell.v === "Ускорено") cell.s.fill = { fgColor: { rgb: "F397C7" } }; // Синий
                    if (cell.v === "В работе") cell.s.fill = { fgColor: { rgb: "FCC6E4" } }; // Розовый
                }
            }
        }

        // Ширина колонок
        ws['!cols'] = [
            { wch: 25 }, { wch: 20 }, { wch: 20 }, { wch: 20 },
            { wch: 25 }, { wch: 6 }, { wch: 6 }, { wch: 6 }, { wch: 15 }
        ];

        // Объединяем ячейки для заголовков "СТРОЙКА" и "ИССЛЕДОВАНИЯ" (на всю ширину)
        ws['!merges'] = [
            { s: { r: 0, c: 0 }, e: { r: 0, c: 8 } }, // Стройка
            { s: { r: issledStartRow, c: 0 }, e: { r: issledStartRow, c: 8 } } // Исследования
        ];

        XLSX.utils.book_append_sheet(wb, ws, "Очередь");

        // Скачивание
        const dateStr = new Date().toLocaleDateString('ru-RU').replace(/\./g, '-');
        XLSX.writeFile(wb, `Очередь_Бафов_${dateStr}.xlsx`);
        
        showToast("Excel-файл успешно скачан!");

    } catch (error) {
        console.error("Ошибка экспорта:", error);
        alert("Ошибка при создании Excel: " + error.message);
    }
}


function showFinishNotification(playerName, type, remDays) {
    // 1. Находим или создаем контейнер
    let container = document.querySelector('.finish-toast-container');
    if (!container) {
        container = document.createElement('div');
        container.className = 'finish-toast-container';
        document.body.appendChild(container);
    }

    // 2. Создаем уведомление
    const toast = document.createElement('div');
    toast.className = `finish-toast ${type === 'Стройка' ? 'stroyka' : 'issledovanie'}`;
    
    const typeText = type === 'Стройка' ? 'стройку' : 'исследование';
    toast.innerHTML = `Игрок <strong>${playerName}</strong> скоро закончит ${typeText} (осталось ${remDays} дн.)`;
    
    container.appendChild(toast);
    
    // Показываем с анимацией
    setTimeout(() => toast.classList.add('show'), 10);
    
    // Скрываем через 5 секунд и удаляем элемент
    setTimeout(() => {
        toast.classList.remove('show');
        setTimeout(() => {
            if (toast.parentNode) toast.parentNode.removeChild(toast);
            // Если в контейнере больше нет уведомлений, удаляем и его
            if (container.children.length === 0) {
                container.parentNode.removeChild(container);
            }
        }, 400);
    }, 5000);
}

window.copyNick = function(name) {
    if (!name) return;
    navigator.clipboard.writeText(name).then(() => {
        showToast(`Ник "${name}" скопирован!`);
    }).catch(() => {
        // Fallback для старых браузеров
        const textArea = document.createElement('textarea');
        textArea.value = name;
        document.body.appendChild(textArea);
        textArea.select();
        document.execCommand('copy');
        document.body.removeChild(textArea);
        showToast(`Ник "${name}" скопирован!`);
    });
};

window.clearAllianceSearch = function() {
    const input = document.getElementById('alliance-search');
    if (input) {
        input.value = '';
        localStorage.setItem('allianceSearch', '');
        filterAlliance();
    }
};

async function updateQueueStats() {
    const { data, error } = await db.from('queue').select('*').order('sort_order', { ascending: true });
    if (error || !data) return;

    data.forEach(row => {
        const card = document.querySelector(`.player-card[data-id="${row.id}"]`);
        if (!card) return;

        const startDate = new Date(`${row.start_date}T${row.start_time || '00:00:00'}`);
        const today = new Date();
        let diffMs = Math.max(0, today - startDate);
        let passedDays = diffMs / (1000 * 60 * 60 * 24);

        const b5 = row.buff_5 || 0, b10 = row.buff_10 || 0, b15 = row.buff_15 || 0;
        let rem = Math.max(0, row.total_days - passedDays);
        rem = rem * Math.pow(0.95, b5) * Math.pow(0.90, b10) * Math.pow(0.85, b15);
        rem = Math.round(rem * 100) / 100;

        const remTextEl = card.querySelector(`#rem-text-${row.id}`);
        const progressEl = card.querySelector(`#progress-${row.id}`);
        const statusEl = card.querySelector(`#status-${row.id}`);
        if (remTextEl) remTextEl.textContent = `${rem}/${row.total_days} дн.`;
        if (progressEl) progressEl.value = Math.max(0, Math.min(100, (rem / row.total_days) * 100));
        if (statusEl) {
            let statusText = "В работе", statusClass = "status-Вработе";
            if (rem < 10.99) { statusText = "Закончено"; statusClass = "status-Закончено"; }
            else if (b5 > 0 || b10 > 0 || b15 > 0) { statusText = "Ускорено"; statusClass = "status-Ускорено"; }
            statusEl.textContent = statusText;
            statusEl.className = `status-badge ${statusClass}`;
        }
    });
}

window.toggleSidebar = function() {
    const sidebar = document.getElementById('sidebar');
    sidebar.classList.toggle('open');
    if (sidebar.classList.contains('open')) {
        updateSidebar();
    }
};

async function updateSidebar() {
    try {
        const { data } = await db.from('queue').select('*').order('sort_order', { ascending: true });
        if (!data) return;

        const stroyka = data.filter(r => r.type === 'Стройка');
        const issled = data.filter(r => r.type === 'Исследование');

        const formatList = (rows) => rows.map((row, i) => {
            const startDate = new Date(`${row.start_date}T${row.start_time || '00:00:00'}`);
            const today = new Date();
            let diffMs = Math.max(0, today - startDate);
            let passedDays = diffMs / (1000 * 60 * 60 * 24);

            const b5 = row.buff_5 || 0, b10 = row.buff_10 || 0, b15 = row.buff_15 || 0;
            let remDays = Math.max(0, row.total_days - passedDays);
            remDays = remDays * Math.pow(0.95, b5) * Math.pow(0.90, b10) * Math.pow(0.85, b15);

            const fullDays = Math.floor(remDays);
            const remainingHours = Math.round((remDays - fullDays) * 24);
            let finalDays = fullDays, finalHours = remainingHours;
            if (finalHours === 24) { finalDays += 1; finalHours = 0; }

            let timeStr = '';
            if (finalDays > 0) timeStr += `${finalDays}дн. `;
            if (finalHours > 0 || finalDays === 0) timeStr += `${finalHours}ч.`;

            return `${i + 1}. ${row.player_name} — ${timeStr.trim()}`;
        }).join('\n');

        document.getElementById('sidebar-stroyka-list').textContent = stroyka.length ? formatList(stroyka) : 'Пусто';
        document.getElementById('sidebar-issled-list').textContent = issled.length ? formatList(issled) : 'Пусто';
    } catch (e) {
        console.error(e);
    }
}

let selectMode = false;
let selectedIds = new Set();

window.toggleSelectMode = function() {
    selectMode = !selectMode;
    selectedIds.clear();

    document.getElementById('btn-select-mode').style.display = selectMode ? 'none' : '';
    document.getElementById('btn-select-all').style.display = selectMode ? '' : 'none';
    document.getElementById('btn-buff-15').style.display = selectMode ? '' : 'none';
    document.getElementById('btn-buff-10').style.display = selectMode ? '' : 'none';
    document.getElementById('btn-buff-5').style.display = selectMode ? '' : 'none';
    document.getElementById('btn-delete-selected').style.display = selectMode ? '' : 'none';
    document.getElementById('btn-cancel-select').style.display = selectMode ? '' : 'none';

    loadQueue();
};

window.toggleSelectAll = function() {
    const cards = document.querySelectorAll('.player-card');
    const total = cards.length;
    if (total === 0) return;

    if (selectedIds.size >= total) {
        // Снимаем всех
        selectedIds.clear();
        cards.forEach(card => {
            const cb = card.querySelector('.card-checkbox');
            if (cb) cb.checked = false;
        });
    } else {
        // Выбираем всех
        cards.forEach(card => {
            const id = card.getAttribute('data-id');
            if (id) {
                selectedIds.add(parseInt(id));
                const cb = card.querySelector('.card-checkbox');
                if (cb) cb.checked = true;
            }
        });
    }
    updateSelectAllIcon();
};

window.updateSelectAllIcon = function() {
    const btn = document.getElementById('btn-select-all');
    if (!btn) return;
    const cards = document.querySelectorAll('.player-card');
    const total = cards.length;
    if (total === 0) { btn.textContent = '☐'; return; }
    btn.textContent = (selectedIds.size >= total) ? '☑' : '☐';
};

window.deleteSelected = async function() {
    if (selectedIds.size === 0) { alert("Выберите игроков!"); return; }
    openConfirmDeleteSelected();
};

window.confirmDeleteSelected = async function() {
    closeConfirmDeleteSelected();
    for (let id of selectedIds) {
        await db.from('queue').delete().eq('id', id);
        await logHistory(`Удален(а) выбранный игрок (id ${id})`);
    }
    selectedIds.clear();
    selectMode = false;
    toggleSelectMode();
    await loadQueue();
};

window.buffSelected = async function(percent) {
    if (selectedIds.size === 0) { alert("Выберите игроков!"); return; }
    for (let id of selectedIds) {
        await applyBuff(id, percent, 1);
    }
    selectedIds.clear();
    selectMode = false;
    toggleSelectMode();
};

window.toggleSelect = function(rowId, checked) {
    if (checked) selectedIds.add(rowId);
    else selectedIds.delete(rowId);
    updateSelectAllIcon();
};

// --- Глобальная навигация стрелками в списках «Кто скинул» ---
document.addEventListener('keydown', (e) => {
    if (!['ArrowDown', 'ArrowUp', 'Enter'].includes(e.key)) return;
    const input = document.activeElement;
    if (!input || !input.classList.contains('sender-input')) return;
    const idMatch = input.id.match(/sender-search-(\d+)/);
    if (!idMatch) return;
    const dropdown = document.getElementById(`sender-dropdown-${idMatch[1]}`);
    if (!dropdown || !dropdown.classList.contains('active')) return;
    const items = dropdown.querySelectorAll('.dropdown-item');
    if (!items.length) return;

    let idx = Array.from(items).findIndex(el => el.classList.contains('highlighted'));
    if (e.key === 'ArrowDown') { idx = (idx + 1) % items.length; e.preventDefault(); }
    if (e.key === 'ArrowUp') { idx = (idx - 1 + items.length) % items.length; e.preventDefault(); }
    items.forEach((el, i) => el.classList.toggle('highlighted', i === idx));
    if (e.key === 'Enter') { e.preventDefault(); if (items[idx]) items[idx].click(); }
});

window.clearBuffs = async function(rowId, playerName) {
    // if (!confirm(`Сбросить все бафы у ${playerName}?`)) return;
    const { error } = await db.from('queue').update({
        buff_5: 0, buff_10: 0, buff_15: 0,
        sender_5: null, sender_10: null, sender_15: null
    }).eq('id', rowId);
    if (error) { alert("Ошибка: " + error.message); return; }
    await logHistory(`Сброшены все бафы у ${playerName}`);
    await updateCardStats(rowId);
    await loadHistory();
};

window.openConfirmDeleteSelected = function() {
    if (selectedIds.size === 0) {
        alert("Выберите игроков!");
        return;
    }
    document.getElementById('confirm-delete-selected-text').textContent =
        `Удалить ${selectedIds.size} записей?`;
    document.getElementById('confirm-delete-selected-modal').classList.add('active');
};

window.closeConfirmDeleteSelected = function() {
    document.getElementById('confirm-delete-selected-modal').classList.remove('active');
};

init();

setInterval(() => {
    // Обновляем дату в поле (на случай смены дня)
    const dateInput = document.getElementById('add-date');
    if (dateInput) {
        const todayStr = getTodayStr();
        if (dateInput.value !== todayStr) {
            dateInput.value = todayStr;
            dateInput.max = todayStr;
        }
    }
    
    if (editingRowId === null) {
        updateQueueStats();
    }
}, 30000);

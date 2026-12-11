// --- ВСТАВЬТЕ СЮДА ВАШИ ДАННЫЕ ИЗ SUPABASE ---
const SUPABASE_URL = "https://bmehaloqprmtefkgnfuc.supabase.co"; 
const SUPABASE_ANON_KEY = "sb_publishable_UArJchwbpqLyrET9014KDQ_oGjg6G2l";
// ---------------------------------------------

const db = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

let playersList = [];
let currentFilter = "Все";
let editingRowId = null;

async function init() {
    // --- ПРОВЕРКА СОХРАНЕННОЙ ВКЛАДКИ ---
    const savedTab = localStorage.getItem('currentTab') || 'manager';
    switchTab(savedTab); // Восстанавливаем вкладку при загрузке

    const dateInput = document.getElementById('add-date');
    if (dateInput) {
        const todayStr = new Date().toISOString().split('T')[0];
        dateInput.value = todayStr;
        dateInput.max = todayStr;
    }
    toggleTimeInput();

    await refreshUI();
    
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
    
    function renderDropdown(list) {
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
            loadQueue();
        });
    });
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
        start_date = now.toISOString().split('T')[0];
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
    
    initDragAndDrop();
}

function createCard(row, num) {
    const div = document.createElement('div');
    div.className = 'player-card';
    div.setAttribute('draggable', 'true');

    if (editingRowId === row.id) {
        const todayStr = new Date().toISOString().split('T')[0];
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

    div.innerHTML = `
        <div class="player-header">
            <div class="player-info-group">
                <h3><span class="queue-number">${num}</span> ${row.player_name}</h3>
                <p>${row.start_date.split('-').reverse().join('.')} | <strong>${row.total_days} дн.</strong></p>
                <span class="status-badge ${statusClass}">${statusText}</span>
            </div>
            <div>
                <button class="action-btn" onclick="startEdit(${row.id})" title="Редактировать">✏️</button>
                <button class="action-btn" onclick="deleteRow(${row.id}, '${row.player_name.replace(/'/g, "\\'")}')" title="Удалить">🗑️</button>
            </div>
        </div>
        
        <div class="progress-container">
            <span class="progress-text">${rem} дн.</span>
            <progress value="${progressVal}" max="100"></progress>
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
            <button onclick="applyBuff(${rowId}, '${percent}', 1)">${percent}% - ${count}</button>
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

    const currentWho = row.sender_5 || row.sender_10 || row.sender_15 || "";

    await db.from('queue').update({ [colBuff]: currentVal + delta }).eq('id', rowId);

    const { data: otherRows } = await db.from('queue').select('*')
        .eq('player_name', row.player_name).eq('type', row.type).neq('id', rowId);
    
    if (otherRows) {
        for (let oRow of otherRows) {
            const oVal = oRow[colBuff] || 0;
            if (delta < 0 && oVal <= 0) continue;
            await db.from('queue').update({ [colBuff]: oVal + delta }).eq('id', oRow.id);
        }
    }

    if (currentWho && currentWho !== row.player_name) {
        const { data: senderRows } = await db.from('queue').select('*')
            .eq('player_name', currentWho).eq('type', row.type);
        
        if (senderRows) {
            for (let sRow of senderRows) {
                const sVal = sRow[colBuff] || 0;
                if (delta < 0 && sVal <= 0) continue;
                await db.from('queue').update({ [colBuff]: sVal + delta }).eq('id', sRow.id);
            }
        }
    }

    let logMsg = "";
    if (currentWho) {
        if (delta > 0) {
            logMsg = `${row.player_name} получил(а) ${percent}% от ${currentWho} (${row.type})`;
        } else {
            logMsg = `${row.player_name} потерял(а) ${percent}% от ${currentWho} (${row.type})`;
        }
    } else {
        if (delta > 0) {
            logMsg = `${row.player_name} получил(а) ${percent}% (${row.type})`;
        } else {
            logMsg = `${row.player_name} потерял(а) ${percent}% (${row.type})`;
        }
    }
    
    await logHistory(logMsg);
    await refreshUI();
}

async function updateSender(rowId, newWho, b5, b10, b15) {
    const updateData = {};
    if (b5 > 0) updateData['sender_5'] = newWho || null;
    if (b10 > 0) updateData['sender_10'] = newWho || null;
    if (b15 > 0) updateData['sender_15'] = newWho || null;
    
    if (Object.keys(updateData).length > 0) {
        await db.from('queue').update(updateData).eq('id', rowId);
        await loadQueue();
    }
}

async function clearSender(rowId) {
    await db.from('queue').update({ sender_5: null, sender_10: null, sender_15: null }).eq('id', rowId);
    await loadQueue();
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
        await refreshUI();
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
    const input = document.getElementById(`sender-search-${rowId}`);
    
    // Если в поле уже введено имя, сбрасываем его при фокусе для удобства поиска
    if (input.value) {
        input.value = "";
    }
    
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
    // 1. Убираем класс active у всех кнопок и контента
    document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach(content => content.classList.remove('active'));

    // 2. Добавляем active нужной кнопке и контенту
    const activeBtn = document.querySelector(`.tab-btn[onclick="switchTab('${tabId}')"]`);
    const activeContent = document.getElementById(`tab-${tabId}`);
    
    if (activeBtn) activeBtn.classList.add('active');
    if (activeContent) activeContent.classList.add('active');

    // 3. Сохраняем выбор в браузере
    localStorage.setItem('currentTab', tabId);

    // 4. Запускаем загрузку данных для нужной вкладки
    if (tabId === 'stats') {
        loadStats();
    }
    if (tabId === 'manager') {
        // Если нужно, чтобы при возврате обновлялась очередь
        loadQueue(); 
    }
        if (tabId === 'alliance') {
        loadAlliance(); 
    }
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

// --- ЛОГИКА ДЛЯ СОЮЗНИКОВ ---

// Загрузка таблицы (вызывается при переключении вкладки и радио-кнопок)
window.loadAlliance = async function() {
    const mode = document.querySelector('input[name="alliance-mode"]:checked').value;
    const thead = document.getElementById('alliance-thead');
    const tbody = document.getElementById('alliance-tbody');

    try {
        let data = [];
        if (mode === 'active') {
            const { data: res } = await db.from('alliance').select('*').order('name');
            data = res || [];
            thead.innerHTML = `<tr><th>Ник</th><th>Позиция</th><th>Электро</th><th>Спец. отряд (%)</th><th>Использование бафов</th><th>Действия</th></tr>`;
        } else {
            const { data: res } = await db.from('departed').select('*').order('name');
            data = res || [];
            thead.innerHTML = `<tr><th>Ник</th><th>Позиция</th><th>Электро</th><th>Куда ушел</th><th>Причина</th><th>Действия</th></tr>`;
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
                    <td><strong>${row.name}</strong></td>
                    <td><span class="badge status-Вработе">${row.position}</span></td>
                    <td>${row.electro_level}</td>
                    <td>${row.special_forces}%</td>
                    <td>${row.buffs_usage}</td>
                    <td class="table-actions">
                        <button onclick="editAllianceMember(${row.id}, 'active')">✏️</button>
                        <button onclick="deleteAllianceMember(${row.id}, 'active')">🗑️</button>
                    </td>
                `;
            } else {
                tr.innerHTML = `
                    <td><strong>${row.name}</strong></td>
                    <td><span class="badge status-Ускорено">${row.position}</span></td>
                    <td>${row.electro_level}</td>
                    <td>${row.destination || '-'}</td>
                    <td>${row.reason || '-'}</td>
                    <td class="table-actions">
                        <button onclick="deleteAllianceMember(${row.id}, 'departed')">🗑️</button>
                    </td>
                `;
            }
            tbody.appendChild(tr);
        });

    } catch (error) {
        console.error("Ошибка загрузки союзников:", error);
        tbody.innerHTML = `<tr><td colspan="6" style="color:red;">Ошибка: ${error.message}</td></tr>`;
    }
};

// --- УПРАВЛЕНИЕ СОЮЗНИКАМИ ---

// 1. Загрузка таблицы
// 1. Загрузка таблицы
window.loadAlliance = async function() {
    const mode = document.querySelector('input[name="alliance-mode"]:checked').value;
    const thead = document.getElementById('alliance-thead');
    const tbody = document.getElementById('alliance-tbody');

    // Показываем загрузку
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center; padding: 20px;">Загрузка...</td></tr>';

    try {
        let data = [];
        if (mode === 'active') {
            const { data: res } = await db.from('alliance').select('*').order('sort_order', { ascending: true });
            data = res || [];
            thead.innerHTML = `<tr><th>Ник</th><th>Позиция</th><th>Электро</th><th>Спец. отряд (%)</th><th>Использование бафов</th><th>Действия</th></tr>`;
        } else {
            const { data: res } = await db.from('departed').select('*').order('id', { ascending: true });
            data = res || [];
            thead.innerHTML = `<tr><th>Ник</th><th>Позиция</th><th>Электро</th><th>Информация об уходе</th><th>Действия</th></tr>`;
        }

        const countEl = document.getElementById('alliance-count');
        if (countEl) countEl.textContent = data.length;

        tbody.innerHTML = '';
        if (data.length === 0) {
            tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;">Нет данных</td></tr>`;
            return;
        }

        data.forEach(row => {
            const tr = document.createElement('tr');
            if (mode === 'active') {
                tr.innerHTML = `
                    <td><strong>${row.name}</strong></td>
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
                    <td><strong>${row.name}</strong></td>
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
    document.getElementById('modal-position').value = mode === 'active' ? 'R1' : 'R0';
    document.getElementById('modal-electro').value = '';
    document.getElementById('modal-special').value = '0';
    document.getElementById('modal-buffs').value = 'знает';
    
    // Скрываем/показываем поля в зависимости от вкладки
    document.getElementById('active-fields').style.display = mode === 'active' ? 'block' : 'none';
    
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
    document.getElementById('modal-electro').value = res.electro_level || '';
    
    // Показываем блок с полями
    document.getElementById('active-fields').style.display = 'block';
    
    // Заполняем поля (даже если их нет в базе, они будут пустыми)
    document.getElementById('modal-position').value = res.position || (table === 'alliance' ? 'R1' : 'R0');
    document.getElementById('modal-special').value = res.special_forces || 0;
    document.getElementById('modal-buffs').value = res.buffs_usage || 'знает';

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
            // Для ушедших
            const currentInfo = id ? (await db.from('departed').select('departure_info').eq('id', id).single()).data?.departure_info : '';
            const departureInfo = prompt("Информация об уходе:", currentInfo || '');
            
            // В таблице departed НЕТ полей special_forces и buffs_usage, поэтому не отправляем их
            const dataToSave = {
                name: name, 
                position: document.getElementById('modal-position').value,
                electro_level: document.getElementById('modal-electro').value.trim() || null,
                departure_info: departureInfo || null
            };
            
            if (id) {
                await db.from('departed').update(dataToSave).eq('id', id);
            } else {
                await db.from('departed').insert([dataToSave]);
            }
        } else {
            // Для действующих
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
        loadAlliance();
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

// 6. Вспомогательные функции для модалок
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


init();

setInterval(() => {
    if (editingRowId === null) {
        loadQueue();
    }
}, 30000);
(() => {
  const C = window.CHAMI_CONFIG;
  const $ = id => document.getElementById(id);
  if (!C || !C.SUPABASE_URL || !C.SUPABASE_ANON_KEY) {
    $('loginMessage').textContent = 'إعدادات Supabase غير موجودة في config.js.';
    return;
  }
  let token = null, currentUser = null, products = [], orders = [], editingId = null;
  const money = n => new Intl.NumberFormat('fr-DZ').format(Number(n) || 0) + ' دج';
  const escapeHtml = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const authHeaders = () => ({ apikey:C.SUPABASE_ANON_KEY, Authorization:`Bearer ${token}` });

  // Handles empty responses (including 204) safely instead of trying to parse them as JSON.
  async function api(path, options={}) {
    const response = await fetch(C.SUPABASE_URL + path, {
      ...options,
      headers: {...authHeaders(), 'Content-Type':'application/json', ...(options.headers || {})}
    });
    const body = await response.text();
    if (!response.ok) {
      let message = body;
      try {
        const parsed = JSON.parse(body);
        message = parsed.message || parsed.hint || parsed.details || body;
      } catch {}
      throw new Error(message || `HTTP ${response.status}`);
    }
    if (!body || response.status === 204) return null;
    try { return JSON.parse(body); }
    catch { throw new Error('استجابة غير متوقعة من الخادم.'); }
  }

  function message(text, error=false) {
    $('globalMessage').textContent = text;
    $('globalMessage').style.color = error ? 'var(--red)' : 'var(--green)';
  }
  function showView(name) {
    document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === name+'View'));
    document.querySelectorAll('.nav-link[data-view]').forEach(b => b.classList.toggle('active', b.dataset.view === name));
    $('pageTitle').textContent = ({overview:'نظرة عامة',products:'إدارة المنتجات',orders:'إدارة الطلبات'})[name];
    $('sidebar').classList.remove('open');
  }
  document.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => showView(b.dataset.view)));
  document.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => showView(b.dataset.go)));
  $('menuBtn').addEventListener('click', () => $('sidebar').classList.toggle('open'));

  $('loginForm').addEventListener('submit', async e => {
    e.preventDefault();
    const btn = $('loginBtn'); btn.disabled = true; btn.textContent = 'جارٍ التحقق...';
    $('loginMessage').textContent = '';
    try {
      const r = await fetch(C.SUPABASE_URL + '/auth/v1/token?grant_type=password', {
        method:'POST',
        headers:{apikey:C.SUPABASE_ANON_KEY,'Content-Type':'application/json'},
        body:JSON.stringify({email:$('email').value.trim(),password:$('password').value})
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.msg || data.message || 'البريد الإلكتروني أو كلمة المرور غير صحيحة.');
      token = data.access_token; currentUser = data.user;
      const admins = await api(`/rest/v1/store_admins?select=user_id&user_id=eq.${encodeURIComponent(currentUser.id)}`);
      if (!admins || !admins.length) throw new Error('هذا الحساب غير مضاف كمسؤول للمتجر. أضف UUID في جدول store_admins داخل Supabase.');
      $('loginScreen').hidden = true; $('appShell').hidden = false;
      $('adminEmail').textContent = currentUser.email || 'المسؤول';
      await refreshAll();
    } catch(err) {
      token = null; currentUser = null;
      $('loginMessage').textContent = err.message;
    } finally { btn.disabled = false; btn.textContent = 'تسجيل الدخول'; }
  });

  async function refreshAll() {
    message('جارٍ تحميل بيانات المتجر...');
    try {
      [products, orders] = await Promise.all([
        api('/rest/v1/products?select=id,name,price,stock,category,image_url,is_active,description,created_at&order=created_at.desc'),
        api('/rest/v1/orders?select=id,customer_name,phone,address,total,status,created_at,items&order=created_at.desc')
      ]);
      renderProducts(); renderOrders(); renderOverview(); message('تم تحديث البيانات.');
    } catch(err) { message('تعذر تحميل البيانات: ' + err.message, true); }
  }
  function renderOverview() {
    $('statProducts').textContent = products.length;
    $('statOrders').textContent = orders.length;
    $('statNewOrders').textContent = orders.filter(o => (o.status || 'جديد') === 'جديد').length;
    $('statRevenue').textContent = money(orders.reduce((s,o)=>s+Number(o.total||0),0));
    $('ordersBadge').textContent = orders.filter(o => (o.status || 'جديد') === 'جديد').length;
    const recent = orders.slice(0,5);
    $('recentOrders').innerHTML = recent.length ? recent.map(o => `<tr><td>#${o.id}</td><td>${escapeHtml(o.customer_name || '—')}</td><td>${money(o.total)}</td><td>${statusPill(o.status)}</td><td>${date(o.created_at)}</td></tr>`).join('') : '<tr><td colspan="5" class="empty">لا توجد طلبات حتى الآن.</td></tr>';
  }
  function statusPill(status) {
    const s = status || 'جديد';
    const cls = s === 'مكتمل' ? 'good' : s === 'ملغي' ? 'off' : '';
    return `<span class="pill ${cls}">${escapeHtml(s)}</span>`;
  }
  function date(value) {
    if (!value) return '—';
    const d = new Date(value);
    return isNaN(d) ? '—' : d.toLocaleDateString('ar-DZ',{year:'numeric',month:'short',day:'numeric'});
  }
  function renderProducts() {
    const q = $('productSearch').value.trim().toLowerCase();
    const rows = products.filter(p => `${p.name||''} ${p.category||''}`.toLowerCase().includes(q));
    $('productCount').textContent = `${rows.length} منتج`;
    $('productsTable').innerHTML = rows.length ? rows.map(p => `<tr>
      <td><div class="product-cell">${p.image_url ? `<img src="${escapeHtml(p.image_url)}" alt="">` : '<span class="product-placeholder">CS</span>'}<b>${escapeHtml(p.name)}</b></div></td>
      <td>${escapeHtml(p.category || 'other')}</td><td>${money(p.price)}</td><td>${Number(p.stock)||0}</td>
      <td><span class="pill ${p.is_active ? 'good':'off'}">${p.is_active ? 'ظاهر':'مخفي'}</span></td>
      <td><div class="row-actions"><button class="small-btn" data-edit="${p.id}">تعديل</button><button class="small-btn danger" data-delete="${p.id}">حذف</button></div></td>
    </tr>`).join('') : '<tr><td colspan="6" class="empty">لا توجد منتجات مطابقة.</td></tr>';
  }
  function renderOrders() {
    const q = $('orderSearch').value.trim().toLowerCase(), f = $('orderFilter').value;
    const rows = orders.filter(o => (`${o.id} ${o.customer_name||''} ${o.phone||''}`).toLowerCase().includes(q) && (!f || (o.status||'جديد') === f));
    $('ordersTable').innerHTML = rows.length ? rows.map(o => `<tr>
      <td>#${o.id}</td><td>${escapeHtml(o.customer_name||'—')}</td><td>${escapeHtml(o.phone||'—')}</td>
      <td>${escapeHtml(o.address||'—')}</td><td>${money(o.total)}</td>
      <td><select class="status-select" data-status="${o.id}">${['جديد','قيد المعالجة','تم الشحن','مكتمل','ملغي'].map(s=>`<option ${((o.status||'جديد')===s)?'selected':''}>${s}</option>`).join('')}</select></td>
      <td>${date(o.created_at)}</td>
    </tr>`).join('') : '<tr><td colspan="7" class="empty">لا توجد طلبات مطابقة.</td></tr>';
  }

  function openProduct(p=null) {
    editingId = p ? p.id : null;
    $('productForm').reset();
    $('productId').value = p?.id || '';
    $('productName').value = p?.name || '';
    $('productPrice').value = p?.price ?? '';
    $('productStock').value = p?.stock ?? 0;
    $('productCategory').value = p?.category || '';
    $('productDescription').value = p?.description || '';
    $('productActive').checked = p ? !!p.is_active : true;
    $('productMessage').textContent = '';
    $('dialogTitle').textContent = p ? 'تعديل المنتج' : 'إضافة منتج جديد';
    $('saveProductBtn').textContent = p ? 'حفظ التعديلات' : 'حفظ المنتج';
    $('productDialog').showModal();
  }
  function closeProduct() { $('productDialog').close(); editingId = null; }
  $('addProductBtn').addEventListener('click', () => openProduct());
  $('closeDialog').addEventListener('click', closeProduct);
  $('cancelDialog').addEventListener('click', closeProduct);
  $('productsTable').addEventListener('click', async e => {
    const edit = e.target.closest('[data-edit]'), del = e.target.closest('[data-delete]');
    if (edit) openProduct(products.find(p => String(p.id) === edit.dataset.edit));
    if (del) {
      const p = products.find(x => String(x.id) === del.dataset.delete);
      if (!p || !confirm(`هل تريد حذف المنتج «${p.name}»؟`)) return;
      try { await api(`/rest/v1/products?id=eq.${p.id}`,{method:'DELETE'}); await refreshAll(); }
      catch(err) { message('تعذر حذف المنتج: '+err.message,true); }
    }
  });
  $('productForm').addEventListener('submit', async e => {
    e.preventDefault();
    const btn = $('saveProductBtn'); btn.disabled = true; $('productMessage').textContent = 'جارٍ الحفظ...';
    try {
      let image_url = products.find(p=>p.id===editingId)?.image_url || '';
      const file = $('productPhoto').files[0];
      if (file) {
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g,'_');
        const path = `${currentUser.id}/${Date.now()}-${safeName}`;
        const upload = await fetch(`${C.SUPABASE_URL}/storage/v1/object/products/${path}`, {
          method:'POST', headers:{...authHeaders(),'Content-Type':file.type || 'application/octet-stream','x-upsert':'true'}, body:file
        });
        if (!upload.ok) throw new Error(await upload.text());
        image_url = `${C.SUPABASE_URL}/storage/v1/object/public/products/${path}`;
      }
      const payload = {
        name:$('productName').value.trim(), price:Number($('productPrice').value),
        stock:Number($('productStock').value)||0, category:$('productCategory').value.trim()||'other',
        description:$('productDescription').value.trim(), image_url, is_active:$('productActive').checked
      };
      if (editingId) await api(`/rest/v1/products?id=eq.${editingId}`,{method:'PATCH',headers:{Prefer:'return=minimal'},body:JSON.stringify(payload)});
      else await api('/rest/v1/products',{method:'POST',headers:{Prefer:'return=minimal'},body:JSON.stringify(payload)});
      closeProduct(); await refreshAll();
    } catch(err) { $('productMessage').textContent = 'حدث خطأ: '+err.message; }
    finally { btn.disabled = false; }
  });

  $('ordersTable').addEventListener('change', async e => {
    const select = e.target.closest('[data-status]'); if (!select) return;
    select.disabled = true;
    try {
      await api(`/rest/v1/orders?id=eq.${select.dataset.status}`,{method:'PATCH',headers:{Prefer:'return=minimal'},body:JSON.stringify({status:select.value})});
      const order = orders.find(o=>String(o.id)===select.dataset.status); if(order) order.status=select.value;
      renderOverview(); $('ordersBadge').textContent = orders.filter(o=>(o.status||'جديد')==='جديد').length;
      message('تم تحديث حالة الطلب.');
    } catch(err) { message('تعذر تحديث الطلب: '+err.message,true); }
    finally { select.disabled = false; }
  });
  $('productSearch').addEventListener('input',renderProducts);
  $('orderSearch').addEventListener('input',renderOrders);
  $('orderFilter').addEventListener('change',renderOrders);
  $('refreshOrders').addEventListener('click',refreshAll);
  $('logoutBtn').addEventListener('click', () => {
    token=null; currentUser=null; products=[]; orders=[];
    $('appShell').hidden=true; $('loginScreen').hidden=false; $('password').value='';
  });
})();

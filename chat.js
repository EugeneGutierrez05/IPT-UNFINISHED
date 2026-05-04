import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js/+esm'

const supabaseUrl = 'https://txjmluwbwvwzokcnelrl.supabase.co'
const supabaseKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InR4am1sdXdid3Z3em9rY25lbHJsIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzcyNjE0OTIsImV4cCI6MjA5MjgzNzQ5Mn0.rFaInFV0_fLLuiIm9uPdrvnGYZJ5FMYhE6KnNhKMYYU'
const supabase = createClient(supabaseUrl, supabaseKey)

let session
let currentUserId
let currentUserEmail
let productId
let sellerId
let sellerName
let productName
let role
let selectedBuyerId = null
let activeMessages = []

const chatMessagesEl = document.getElementById('chat-messages')
const chatForm = document.getElementById('chat-form')
const chatInput = document.getElementById('chat-input')
const chatStatus = document.getElementById('chat-status')
const buyerSelect = document.getElementById('buyer-select')
const sellerViewControls = document.getElementById('seller-view-controls')

const chatChannel = supabase.channel('marketplace-chat-window')

async function init() {
  try {
    parseQueryParams()
    await checkUserSession()
    renderHeader()

    if (role === 'seller') {
      sellerViewControls.style.display = 'block'
      await loadSellerBuyerSessions()
    } else {
      selectedBuyerId = currentUserId
      await loadChatMessages()
    }

    subscribeToChatUpdates()
  } catch (error) {
    showStatus('Unable to initialize chat: ' + error.message, 'critical')
  }
}

function parseQueryParams() {
  const params = new URLSearchParams(window.location.search)
  productId = params.get('productId')
  sellerId = params.get('sellerId')
  sellerName = params.get('sellerName') || 'Seller'
  productName = params.get('productName') || ''
  role = params.get('role') === 'seller' ? 'seller' : 'buyer'

  if (!productId || !sellerId) {
    throw new Error('Missing product or seller information in URL.')
  }
}

async function checkUserSession() {
  const { data } = await supabase.auth.getSession()
  session = data?.session

  if (!session) {
    window.location.href = 'login.html'
    return
  }

  currentUserId = session.user.id
  currentUserEmail = session.user.email
}

function renderHeader() {
  document.getElementById('product-name').textContent = productName
  document.getElementById('seller-name').textContent = sellerName
}

function showStatus(message, type = 'info') {
  chatStatus.textContent = message
  chatStatus.className = `alert ${type}`
  chatStatus.style.display = 'block'
}

function hideStatus() {
  chatStatus.style.display = 'none'
}

async function loadSellerBuyerSessions() {
  const { data, error } = await supabase
    .from('marketplace_chat')
    .select('buyer_id')
    .eq('product_id', productId)
    .eq('seller_id', sellerId)
    .order('created_at', { ascending: false })

  if (error) {
    console.error('Error fetching buyer sessions:', error)
    showStatus('Unable to load buyer sessions.', 'critical')
    return
  }

  const uniqueBuyerIds = [...new Set(data.map(item => item.buyer_id))]

  if (uniqueBuyerIds.length === 0) {
    showStatus('No buyer messages yet. Waiting for a buyer to start the chat.', 'info')
    chatForm.style.display = 'none'
    renderMessages([])
    return
  }

  chatForm.style.display = 'grid'
  hideStatus()

  buyerSelect.innerHTML = ''
  uniqueBuyerIds.forEach(buyerId => {
    const option = document.createElement('option')
    option.value = buyerId
    option.textContent = `Buyer: ${buyerId}`
    buyerSelect.appendChild(option)
  })

  selectedBuyerId = uniqueBuyerIds[0]
  buyerSelect.value = selectedBuyerId
  buyerSelect.addEventListener('change', async () => {
    selectedBuyerId = buyerSelect.value
    await loadChatMessages()
  })

  await loadChatMessages()
}

async function loadChatMessages() {
  if (!selectedBuyerId) {
    renderMessages([])
    return
  }

  const { data, error } = await supabase
    .from('marketplace_chat')
    .select('*')
    .eq('product_id', productId)
    .eq('seller_id', sellerId)
    .eq('buyer_id', selectedBuyerId)
    .order('created_at', { ascending: true })

  if (error) {
    console.error('Error loading chat history:', error)
    showStatus('Unable to load messages.', 'critical')
    return
  }

  activeMessages = data || []
  renderMessages(activeMessages)
}

function renderMessages(messages) {
  const list = messages || []
  chatMessagesEl.innerHTML = ''

  if (list.length === 0) {
    chatMessagesEl.innerHTML = '<div class="chat-empty">No messages yet. Send the first message to start.</div>'
    return
  }

  list.forEach(message => {
    const bubble = document.createElement('div')
    const isMine = message.sender_id === currentUserId
    bubble.className = `chat-bubble ${isMine ? 'chat-bubble-sent' : 'chat-bubble-received'}`
    const senderLabel = isMine ? 'You' : (message.sender_role === 'seller' ? sellerName : 'Buyer')
    bubble.innerHTML = `
      <div class="chat-sender">${senderLabel}</div>
      <div class="chat-text">${escapeHtml(message.message)}</div>
      <div class="chat-time">${new Date(message.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>
    `
    chatMessagesEl.appendChild(bubble)
  })

  chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight
}

function escapeHtml(text) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
}

async function handleSubmit(event) {
  event.preventDefault()
  const text = chatInput.value.trim()
  if (!text || !selectedBuyerId) return

  const senderRole = currentUserId === sellerId ? 'seller' : 'buyer'
  const { error } = await supabase
    .from('marketplace_chat')
    .insert([
      {
        product_id: productId,
        buyer_id: selectedBuyerId,
        seller_id: sellerId,
        sender_id: currentUserId,
        sender_role: senderRole,
        message: text
      }
    ])

  if (error) {
    console.error('Error sending message:', error)
    showStatus('Failed to send message.', 'critical')
    return
  }

  chatInput.value = ''
}

function subscribeToChatUpdates() {
  chatChannel
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'marketplace_chat' }, payload => {
      const record = payload.new
      if (!record) return

      if (record.product_id === productId && record.seller_id === sellerId && record.buyer_id === selectedBuyerId) {
        activeMessages.push(record)
        renderMessages(activeMessages)
      }
    })
    .subscribe(status => {
      if (status === 'SUBSCRIBED') {
        console.log('Chat page subscribed to realtime updates')
      }
    })
}

chatForm.addEventListener('submit', handleSubmit)
init()

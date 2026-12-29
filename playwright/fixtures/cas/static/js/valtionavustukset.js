const username = document.querySelector('#username')
const password = document.querySelector('#password')
const toggle = document.querySelector('.password button')
const accounts = document.querySelectorAll('aside button')

toggle.addEventListener('click', () => {
  const show = password.type === 'password'
  password.type = show ? 'text' : 'password'
  toggle.setAttribute('aria-pressed', String(show))
})

function selectAccount(selected) {
  accounts.forEach((account) => account.setAttribute('aria-pressed', String(account === selected)))
}

accounts.forEach((account) => {
  account.addEventListener('click', () => {
    username.value = account.querySelector('strong').textContent
    password.value = document.querySelector('#test-password').textContent
    selectAccount(account)
    document.querySelector('#submitBtn').focus()
  })
})

document.querySelector('#fm1').addEventListener('input', () => selectAccount(null))

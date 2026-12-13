// SPDX-License-Identifier: MIT
// QA build only. Never fall back to the real SDK or to external navigation.
if (location.origin !== 'https://app.invalid' ||
    typeof window.recordMock !== 'function' ||
    window.liff?.getVersion?.() !== '2.99.0-mock') {
  throw new Error('เปิดเว็บตัวอย่างนี้ผ่าน OA Lab runner เท่านั้น')
}

export default window.liff

// SPDX-License-Identifier: MIT
// In-memory API fixture. Each page starts with its own inventory.
const books = {
  sky:  { title: 'แผนที่ท้องฟ้า', copies: 1 },
  reef: { title: 'สวนใต้ทะเล', copies: 0 }
}

function findBook(code) {
  if (!Object.hasOwn(books, code)) throw new Error('ไม่พบหนังสือในชุดทดสอบ')
  return books[code]
}

export async function getBook(code) {
  return { ...findBook(code) }
}

export async function reserve(code, reader) {
  if (!reader) throw new Error('กรุณาระบุผู้จอง')
  const book = findBook(code)
  const status = book.copies > 0 ? 'จองสำเร็จ' : 'เข้าคิวแล้ว'
  if (book.copies > 0) book.copies--
  return { status, reader, title: book.title }
}

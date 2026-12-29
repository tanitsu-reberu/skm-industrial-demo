export const siteConfig = {
  companyName: "ООО «СКМ»",
  legalName: "Общество с ограниченной ответственностью «Сервис Компрессорных Машин»",
  inn: "9717171905",
  kpp: "771701001",
  ogrn: "1247700722840",
  legalAddress: "129164, г. Москва, вн. г. муниципальный округ Алексеевский, бульвар Ракетный, д. 16",
  director: "Павленко Дмитрий Александрович",
  shortName: "СКМ",
  businessName: "Сервис Компрессорных Машин",
  office: {
    address: "Ракетный бульвар, д. 16, этаж 7, офис 714",
    opens: "09:00",
    closes: "18:00",
    mapUrl: "https://yandex.ru/maps/org/servis_kompressornykh_mashin/10730181897/",
  },
  logoPath: "/logo.png",
  phone: "+7 901 186-08-12",
  phoneHref: "tel:+79011860812",
  email: "i@ooo-skmoscow.ru",
  emailHref: "mailto:i@ooo-skmoscow.ru",
  bankDetails: {
    recipient: "ООО «СКМ»",
    bank: "АО «АЛЬФА-БАНК», г. Москва",
    account: "40702810801570000035",
    correspondentAccount: "30101810200000000593",
    bik: "044525593",
    purpose: "Оплата услуг СКМ по счёту",
  },
};

export function configuredAdminEmail() {
  const email = (process.env.ADMIN_EMAIL ?? process.env.ADMIN_EMAILS)?.trim().toLowerCase();
  return email && /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(email) ? email : null;
}

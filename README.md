# B90 Transfer 3.0
Açık/koyu temalı, tarayıcı tabanlı dosya paylaşımı. Fotoğraf, video ve belgeleri seçip bağlantı oluşturun; alıcı hesap açmadan dosyaları indirir. QR, önceki v2.1 bağlantıları ve doğrudan cihaz aktarımı desteklenir.

## Paylaşım ve hesap
- Misafir bağlantıları 24 saat, hesap bağlantıları 7 gün geçerli. 50 MiB / paylaşım. Hesap için 100 MiB / 30 aktif paylaşım sınırı; Vercel Hobby depolama ve işlem kotası tüm kullanıcılar arasında ortak. Kotalar dolduğunda işlemler durabilir.
- Kullanıcı adı ve en az 12 karakter şifre ile gerçek kayıt/giriş. E-posta doğrulama ve otomatik şifre sıfırlama yoktur. Hesaba erişim için şifreyi güvenli saklayın. Hesap ve paylaşımlar silinebilir.
- Hesap kayıtları sunucuda ayrı B90_ACCOUNT_SECRET ile AES-GCM şifrelenir, şifreler rastgele salt ile scrypt olarak saklanır. HTTP-only Secure SameSite=Lax oturum çerezleri, sunucuda 7 gün süreli oturumlar, giriş denemesi kısıtlamaları. Üretim için BLOB_READ_WRITE_TOKEN ve B90_ACCOUNT_SECRET gerekir. Genel kullanıma büyümeden önce yönetilen kimlik doğrulama, veri tabanı, e-posta kurtarma, kötüye kullanım önlemleri ve bağımsız güvenlik incelemesi önerilir.
- Dosyalar tarayıcıda AES-GCM ile şifrelenir. Misafir paylaşım anahtarı URL fragment'inde kalır; hesabın kayıtlı linki ve anahtarı sunucuda B90_ACCOUNT_SECRET ile şifrelenmiş hesap kaydında saklanır. Linki bilen kişi erişebilir. Şifreli bloblar TTL ile silinir.
- Doğrudan depolama yüklemesi için sınırlı ömürlü, tek parça yolu ve boyuta bağlı Vercel Blob istemci token'ları kullanılır. Tarayıcıdan doğrudan yükleme engellenirse üç paralel sunucu yüklemesi, otomatik tekrar ve aynı sayfada tamamlanan parçaları koruyarak devam. Gerçek hız bağlantı ve depolama bölgesine bağlıdır.
- Doğrudan WebRTC için iki güncel istemci base64 parçalar kullanır; eski istemcilerle binary formatı korunur. SHA-256, IndexedDB, 4 GiB uygulama sınırı, duraklatma ve devam. Kısıtlı ağlarda WebRTC garanti edilmez.

## Testler
Yerel Chromium iki ayrı oturumda gerçek API handler, kontrollü bellek depolaması: 8.4 MB çoklu dosyayı paralel yükleme, geçici hata sonrası otomatik tekrar, yanlış anahtar reddi, ZIP bayt eşitliği, link iptali, kayıt, çıkış, yanlış şifre reddi, farklı oturumda giriş, kayıtlı dosya bağlantısı, silme. Doğrudan aktarım test bağlantısı: eşleşme, 16 MiB tekrar bağlantı/yarım dosya devamı, HEIC dönüşümü, arşiv, ZIP, temalar. Fiziksel iPhone/Huawei üzerinde doğrulanmadı.

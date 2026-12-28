# B90 Transfer v2.1
iPhone, Android/Huawei, tablet ve bilgisayarlar için tarayıcı tabanlı, ücretsiz dosya aktarımı.

## Kullanım
- Dosyalarını seç, **Paylaşım bağlantısı oluştur** düğmesine bas; QR kodunu diğer cihazın kamerasıyla okut veya bağlantıyı diğer cihazda aç. Eşleştirme gerekmez.
- Alıcı, dosyaları cihazına alır; tek tek veya ZIP olarak indirme yapabilir.
- Büyük dosyalarda **Doğrudan aktarım** seçeneğini kullan: alıcı QR oluşturur, diğer cihaz okutur, alıcı bağlantıyı onaylar.
- Klasörler otomatik olarak dosya türüne göre ayrılır. HEIC → JPG isteğe bağlıdır.

## Altyapı, sınırlar ve güvenlik
- Paylaşım bağlantısı: istemcide AES-GCM ile şifreleme, anahtar URL fragment'inde, sunucuya gönderilmez. Şifreli parçalar ve manifest Vercel Blob'da saklanır. Bağlantı 1 saat geçerlidir, şifreli parçalar 1 günlük TTL ile depolanır. Gönderen bağlantıyı iptal edebilir. Bağlantıyı bilen kişi erişebilir; özel olarak paylaşılmalıdır.
- Vercel Hobby kotasına bağlıdır. Bağlantı başına 50 MiB toplam ve 100 dosya; ücretsiz kota dolduğunda depolama işlemleri başarısız olabilir. BLOB_READ_WRITE_TOKEN ortam değişkeni gerekir.
- Doğrudan yöntem: WebRTC DTLS, PeerJS'in ücretsiz sinyal hizmeti, QR 128 bit anahtar ve karşılıklı HMAC doğrulama, alıcı onayı. Her 512 KiB parça SHA-256 ile doğrulanır, IndexedDB'de işlemsel saklanır. Aynı dosyalar ve cihazla yeniden aktarımda doğrulanmış noktadan devam edilebilir. Gönderici sayfası kapanırsa aynı dosyalar tekrar seçilmelidir.
- Doğrudan aktarım başına 4 GiB dosya sınırı; tarayıcı belleği, depolama ve ağ sınırları ayrıca geçerlidir. TURN olmayan kısıtlı ağlarda bağlantı garanti edilmez. 500 MiB üstü ZIP yerine ayrı indirme önerilir.
- HEIC dönüşümü kayıplıdır; bazı HEIC biçimleri desteklenmeyebilir. Kapalıyken dosyalar değişmez.
- Tarayıcı verisi silinirse yerel arşiv/geçmiş/cihaz güveni silinir. Eski 0.4 protokolü uyumsuzdur; iki cihaz da güncellenmelidir.

## Testler
Yerel Chromium'da iki farklı tarayıcı oturumu, PeerJS devre dışı iken 8.4 MB ve ikinci bir dosyanın AES-GCM şifreli paylaşımı, orijinal baytlarla ZIP, yanlış anahtar reddi, iptal, boyut sınırı, açık/koyu tema ve dar ekran test edildi. Yerel testte Blob arabirimi kontrollü bellek deposuyla çalıştırıldı. Fiziksel iPhone/Huawei ve kısıtlı uzak ağ testi henüz yapılmadı.

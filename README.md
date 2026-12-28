# B90 Transfer v2.0
iPhone, Huawei ve diğer WebRTC uyumlu tarayıcılar için cihazdan cihaza aktarım PWA'sı.

## Kullanım
1. İki cihazda aynı HTTPS adresini, güncel 2.0 sürümünü aç.
2. Alıcıda QR oluştur, gönderen cihazın kamerasıyla okut. Alıcı bağlantıyı onaylasın.
3. Bir veya daha fazla dosya seç, klasör seç ve tümünü gönder. Alıcı Dosyalar sekmesinden tekil veya ZIP indirir.
4. Güvenilir cihazlar tarayıcıda hatırlanır; tekrar eşleşmek için otomatik bağlantı veya Ayarlar'daki Bağlan düğmesi kullanılır.

## Teknik notlar
- WebRTC DTLS veri kanalı; PeerJS'in ücretsiz sinyal hizmeti kullanılır. QR 128 bit rastgele, 5 dakika geçerli eşleştirme anahtarı içerir. Yeni çiftler karşılıklı HMAC kimlik doğrulaması ve alıcı onayı kullanır.
- Her 512 KiB parça SHA-256 ile doğrulanır ve IndexedDB'de işlemsel olarak kaydedilir. Aynı dosya/kayıtlı cihaz ve klasör ile yeniden gönderildiğinde doğrulanmış ofsetten devam eder. Gönderici sayfa kapanırsa aynı dosyaları yeniden seçmelidir.
- Dosya başına 4 GiB uygulama sınırı, ayrıca tarayıcı depolama ve bellek sınırları vardır. 500 MiB üstü toplu ZIP yerine ayrı indirme önerilir. Çok büyük dosyalar ve mobil arka plan aktarımı garanti edilmez.
- HEIC → JPG isteğe bağlıdır; dönüştürülmeyen dosyalara dokunulmaz. Dönüşüm kayıplıdır ve bazı HEIC tipleri desteklenmeyebilir.
- Tamamen internetsiz ilk eşleşme, aynı ağdaki bilinmeyen cihazları tarama ve TURN olmayan kısıtlı uzak ağlarda bağlantı garanti edilmez. Depolama yereldir; tarayıcı verisi silinirse arşiv ve cihaz güveni silinir.
- 0.4 ile 2.0 eşleştirmesi uyumlu değildir; iki cihazı da yenilemek gerekir.

## Test durumu
Yerel Chromium'da gerçek PeerJS sinyal bağlantısı ve QR oluşturma başarılı oldu. Ortamda gerçek RTC ICE adayları oluşmadığı için veri yolu kontrollü test bağlantısıyla sınandı: yeni eşleşme onayı, çift yönlü dosya aktarımı, SHA-256 parça doğrulama, orijinal byte'larla ZIP, 16 MiB dosya duraklatma ve alıcı yeniden yüklendikten sonra devam, HEIC → JPEG, arşiv, geçmiş, tema ve dar ekran. Fiziksel iPhone/Huawei testi ve uzak ağ testi henüz yapılmadı.

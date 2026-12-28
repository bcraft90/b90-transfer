# B90 Transfer 3.3.0
Açık/koyu cam efektli B90 arayüzü, dört otomatik dönüşümlü widget ve SVG ikonlar. Üst widget gerçek aktarım sırasında ilerleme ve hızı gösterir; örnek görünüm etiketlidir. Hareket azaltma ayarına uyulur. Fotoğraf, video ve belgeleri paylaşım bağlantısı ya da QR ile gönderin.

## Paylaşım ve hesap
- Misafir: 500 MiB / 24 saat; hesap: 750 MiB / 7 gün; hesap aktif paylaşımları toplamı 1 GiB ve en fazla 30 bağlantı. Vercel Hobby depolama, işlem ve veri aktarım kotası tüm kullanıcılar arasında ortaktır; bu üst sınırlar depolama garantisi değildir. Kotalar dolduğunda işlemler durabilir.
- Kullanıcı adı ve en az 12 karakter şifre. E-posta doğrulaması, otomatik şifre sıfırlama yoktur. Hesap ve paylaşımlar silinebilir.
- Hesap kayıtları B90_ACCOUNT_SECRET ile AES-GCM şifrelenir, şifreler scrypt ve rastgele salt ile saklanır. HTTP-only Secure SameSite=Lax çerezleri, sunucuda 7 günlük oturumlar, giriş denemesi kısıtlamaları. Üretimde BLOB_READ_WRITE_TOKEN ve B90_ACCOUNT_SECRET gerekir. Ölçek büyümeden önce yönetilen kimlik doğrulama, veritabanı, kurtarma, kötüye kullanım önlemleri ve bağımsız güvenlik incelemesi önerilir.
- Dosyalar tarayıcıda AES-GCM ile şifrelenir. Misafir anahtarı URL fragment'inde kalır; hesap bağlantısı ve anahtarı şifreli hesap kaydında saklanır. Linki bilen kişi erişebilir. Şifreli bloblar TTL ile silinir.

## Hız ve büyük dosyalar
- Yeni protokol 4 MiB parça, masaüstünde 6 ve mobilde 4 paralel işçi. Önce küçük şifreli manifest ile doğrudan Blob istemci yükleme yolu denenir; 2,5 saniyede cevap alınmazsa sunucu yolunda manifest ve veri paralel yüklenir. Kısa ömürlü, tek yol/boyut ile sınırlı token'lar uzun aktarımlarda yenilenebilir. 3 MiB kullanan eski v2.1 ve v3.0 bağlantılar okunmaya devam eder.
- Herkese açık Blob deposunda, imzalı paylaşım bağlantısının yetkilendirdiği şifreli parçalar CDN üzerinden doğrudan alınabilir. Özel depo veya CORS/ağ engelinde aynı-origin API güvenli geri dönüş sağlar. Gerçek hız ağ, cihaz ve depolama bölgesine bağlıdır.
- Büyük tek dosya File System Access API destekli masaüstü tarayıcıda doğrudan diske yazılabilir. Diğer tarayıcılarda 100 MiB üzeri indirilen parçalar geçici IndexedDB'de tutulur, özellik yoksa Blob belleğine geri döner. Büyük dosyalar otomatik yerel arşive kopyalanmaz. Büyük ZIP arşivleri talep üzerine oluşturulur (STORE; Blob referansları ve parça CRC32). İndirme tamamlandığında tarayıcı indirmesi denenir; engellendiğinde tekrar indir düğmesi kullanılabilir.
- WebRTC cihaz aktarımı, SHA-256, IndexedDB, 4 GiB uygulama sınırı ve devam etme. Kısıtlı ağlarda bağlantı garantisi yok.

## Yerel testler
- Carousel otomatik geçiş, elle seçim ve duraklatma, temalar ve responsive ekranlar.
- 106 MiB tarayıcı yükleme ve mobil boyutta IndexedDB destekli indirme, SHA-256 birebir eşitlik. 500/750 MiB API sınırları; 125. parça ve eski sınır testi.
- 8.4 MB çoklu dosya, paralel hata sonrası tekrar, yanlış anahtar reddi, ZIP, link iptali, kayıt, giriş, hesap paylaşımı ve silme.
- Doğrudan aktarım kontrollü bağlantı testi, 16 MiB devam, HEIC dönüşümü, ZIP. Fiziksel iPhone/Huawei ve 750 MiB tam aktarım henüz doğrulanmadı.

- Doğrudan aktarım: yeni sürümler arasında 1 MiB doğrulamalı paket, en fazla 4 bekleyen onay, eski istemcilerle 192 KiB uyumlu yol. Gerçek hız MB/sn ve Mbps, tamamlanınca ortalama hız. Son parça kaydedilip doğrulandıktan sonra %100 ve aynı panelde indirme düğmesi.

## 3.3
Gelenler seçim kutuları, filtreye göre tümünü seçme, tekli veya seçilenleri ZIP indirme. Dört ana ekran başlığı, açıklaması ve işlemi kartlarla beraber değişir. Küçük dosyalar için IndexedDB ArrayBuffer yazma ve eski Blob kayıtlarını okuma desteği. Kalıcı kayıt başarısızsa açık sekme başına toplam 64 MiB geçici alım yapılır. Geçici dosyaları sekmeyi kapatmadan indir.

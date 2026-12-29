# B90 Transfer 5.0.0
Açık/koyu cam efektli B90 arayüzü, dört otomatik dönüşümlü widget ve SVG ikonlar. Üst widget gerçek aktarım sırasında ilerleme ve hızı gösterir; örnek görünüm etiketlidir. Hareket azaltma ayarına uyulur. Fotoğraf, video ve belgeleri paylaşım bağlantısı ya da QR ile gönderin.

## Paylaşım ve hesap
- Misafir: 500 MiB / 24 saat; hesap: 750 MiB / 7 gün; hesap aktif paylaşımları toplamı 1 GiB ve en fazla 30 bağlantı. Vercel Hobby depolama, işlem ve veri aktarım kotası tüm kullanıcılar arasında ortaktır; bu üst sınırlar depolama garantisi değildir. Kotalar dolduğunda işlemler durabilir.
- Kullanıcı adı ve en az 12 karakter şifre. E-posta doğrulaması, şifre sıfırlama önceden alınan tek kullanımlık kodu gerektirir. Hesap ve paylaşımlar silinebilir.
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

## 4.0

- Misafirler 1 veya 24 saat, üyeler ayrıca 3 veya 7 gün seçebilir. İsteğe bağlı parola tarayıcıda PBKDF2-SHA256 ile anahtara dönüştürülür. Parola sunucuya gitmez. Kaybolursa geri alınamaz. Güçlü, benzersiz bir parola kullanın. Linkin süresi dolduğunda API erişimi kapanır. Blob silinmesi günlük TTL zamanlamasına bağlıdır.
- Tek oturum ilk indirme isteğiyle başlar, en fazla bir saat sürer. Sayfayı yeniden yüklemeyin. Daha önce alınan kopyalar geri çağrılamaz. Ön izlemeler indirmeden önce görünür. İndirme sayacı tarayıcının bildirdiği tamamlanan aktarımları yaklaşık olarak sayar, benzersiz kişi veya diske kayıt garantisi vermez. En fazla 100 kayıt gösterilir. Bildirimler açık Paylaşımlarım ekranında dakikada bir kontrol edilir.
- Linkten seçim, sadece seçilen dosyalara değen parçaları alır. Ortak parçalar komşu dosyaların baytlarını içerebilir. Parça önbelleği açık sekmede devam sağlar. Otomatik tekrar çevrimiçi olunca, doğrudan aktarımda aynı güvenilir cihazla yeniden bağlanınca yapılır. Manuel duraklatma ve dosya seçici yeniden kullanıcı işlemi gerektirebilir.
- Cihazlar arası üst sınır 8 GiB, yerel ZIP 2 GiB. Gerçek kapasite tarayıcı, bellek, disk ve karşı cihaz sürümüne bağlıdır. Uyumlu masaüstü tarayıcılar büyük dosyaları diske parça parça yazabilir. Bağlantı kotası 500/750 MiB olarak korunur.
- Dosya talebi 5 dakikalık canlı cihaz davetidir. İki cihazın da açık kalması gerekir. Metin .txt olarak gönderilir. Gelenler ve favoriler tarayıcıya özeldir. Profilde süreli bağlantılar görünür. TR/EN arayüzünde bazı hata mesajları Türkçe kalabilir.

## 5.0

- Paylaşımlarım ekranında hesap düzenleme, fotoğraf, cihaz oturumları ve tek kullanımlık kurtarma kodu bulunur. Şifre değişikliği bütün eski oturumları ve önceki kurtarma kodunu geçersiz kılar. Hesap güncellemelerinde Blob ETag ile koşullu yazma kullanılır.
- Gelenler tarayıcıya özeldir. Favori, klasör, ad ve çöp kutusu değişiklikleri karşı cihazı veya mevcut paylaşım bağlantılarını etkilemez. Klasör yolları grup adı olarak düzleştirilir. PDF ve medya oynatımı tarayıcı desteğine bağlıdır.
- Aylık sayılar cihazdaki yeni aktarım kayıtlarından hesaplanır. Hesap kotası aktif sunucu paylaşımlarını kapsar. İsteğe bağlı kullanım ölçümü UTC gününe göre çalışır. Paneldeki hata bilgileri istemci tarafından bildirilen kategorilerdir. Rakamlar kesin kullanıcı veya faturalandırma kaydı değildir.
- Yönetici yetkisi ilk kurulumda özel kodla bir hesaba bağlanır. Kodun kendisini depoya koymayın. Sahip hesabını silmeden önce yetki devrini planlayın. Sahip kaydı depolama alanında korunmalıdır. Yeni kurulumlar kendi rastgele kurulum kodlarını ve doğrulama özetlerini kullanmalıdır.
- Yerel kontroller için node --test tests/*.test.js çalıştırın.

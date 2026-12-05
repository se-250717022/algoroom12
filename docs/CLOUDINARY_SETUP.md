# Cloudinary ile fotoğraf depolama (Firebase Spark planında kalır)

Fotoğraflar artık Firebase Storage'a değil Cloudinary'ye yüklenir. Firestore'da resmin kendisi yoktur, yalnızca Cloudinary adresi (`https://res.cloudinary.com/...`) ve `public_id` değeri saklanır. Firebase Storage ve Blaze planı gerekmez.

## Nasıl çalışır
- **Yükleme:** Uygulama resmi küçültüp (en fazla 1600 px, JPEG) Cloudinary'nin **unsigned upload preset** adresine gönderir. API Secret uygulamada yoktur.
- **İlan fotoğrafı:** `imagePaths` = Cloudinary `public_id` (`algoroom/listings/<uid>/<ilanId>/<rev>-<n>`), `imageUrls` = kalıcı https adresi.
- **Profil fotoğrafı:** `profiles/<uid>` belgesinde `photoUrl` ve `photoPublicId` (`algoroom/profiles/<uid>/<rev>`). Google fotoğrafı olan kullanıcıda fotoğraf korunur, kendi fotoğrafını yüklerse onun yerine geçer, kaldırırsa Google fotoğrafına döner. Telefonla girenler de yükleyebilir.
- **Silme:** Cloudinary dosyası yalnızca API Secret ile silinebilir. Uygulama değiştirilen, kaldırılan veya silinen ilanın dosyalarını `photoDeletions` koleksiyonuna **kuyruğa** yazar. Her gece çalışan GitHub Actions işi (`cloudinary-cleanup.yml`) kuyruğu işler ve hiçbir ilana/profile bağlı olmayan, 24 saatten eski dosyaları da siler. API Secret yalnızca GitHub Secrets'ta durur.

## 1. Cloudinary hesabı aç
1. https://cloudinary.com/users/register_free adresine git, ücretsiz hesap aç, e-postanı doğrula.
2. Giriş yapınca **Settings (dişli) → API Keys** sayfasında üç değer görürsün: **Cloud name**, **API Key**, **API Secret**. Cloud name'i not al. API Key ve Secret'ı şimdilik kopyalamana gerek yok, 5. adımda gireceksin. Secret'ı kimseyle paylaşma, koda yazma.

## 2. Upload preset oluştur
**Settings → Upload → Upload presets → Add upload preset** (menü adları sürüme göre biraz farklı olabilir):

| Ayar | Değer |
|---|---|
| Upload preset name | `algoroom_unsigned` |
| Signing mode | **Unsigned** |
| Asset folder | boş bırak (klasörü uygulama `public_id` ile verir) |
| Use filename or externally defined Public ID | **Açık** |
| Unique filename | **Kapalı** |
| Overwrite | **Kapalı** |
| Allowed formats | `jpg,jpeg,png,webp` |
| Incoming transformation | `c_limit,w_1600,h_1600` |
| Access mode / Delivery type | Public / upload |

Kaydet. Preset adını (`algoroom_unsigned`) not al.

## 3. Güvenlik ayarları
**Settings → Security** sayfasında:
- **Strict transformations** seçeneğini **açma**. Açarsan listelerdeki küçük resim adresleri (`c_limit,w_800,q_auto,f_auto`) engellenir.
- "Restricted media types" bölümünde resim dışındaki türleri (video, raw) kapalı tut, açıksa kapat.

### Unsigned preset'in riski (bilmen gereken)
Cloud name ve preset adı, yayınlanan web uygulamasının içinde görünür. Bu iki değeri bilen biri preset kurallarına uyan dosyaları hesabına yükleyebilir. Bu tek başına hesabını ele geçirmez. Silme, listeleme veya ayar değiştirme için API Secret gerekir. Ama depolama ve bant genişliği kotanı doldurabilir. Önlemler:
- Preset yalnızca resim biçimlerini kabul eder ve 1600 px'e sınırlar.
- Hiçbir ilana/profile bağlı olmayan dosyalar 24 saat sonra temizlik işiyle silinir.
- Firestore kuralları yalnızca kendi klasöründeki (`algoroom/.../<uid>/...`) adreslerin ilana/profile yazılmasına izin verir.
- Kötüye kullanım görürsen preset'i silip yenisini oluşturabilirsin.
- Daha güçlü çözüm: sunucuda imzalı yükleme. Bunun için küçük bir sunucu (ör. ücretsiz Cloudflare Worker) gerekir. Firebase Functions Blaze ister.
Not: Yükleme ilerlemesi dosya başına gösterilir (3 fotoğraftan 2'si bitti gibi), tek dosyanın içindeki byte ilerlemesi yoktur.

## 4. GitHub'a ekle
**Settings → Secrets and variables → Actions**:

**Variables** sekmesi (herkese açık değerler):
- `CLOUDINARY_CLOUD_NAME` = Cloud name
- `CLOUDINARY_UPLOAD_PRESET` = `algoroom_unsigned`

**Secrets** sekmesi (gizli, **New repository secret**):
- `CLOUDINARY_API_KEY`
- `CLOUDINARY_API_SECRET`
- `FIREBASE_SERVICE_ACCOUNT`: Firebase Console → Project settings → **Service accounts** → **Generate new private key**. İnen JSON dosyasının **tüm içeriğini** yapıştır. Dosyayı depoya yükleme.

`FIREBASE_STORAGE_BUCKET` değişkenine artık gerek yok, silebilirsin.

## 5. Firestore kurallarını yayınla
`firestore.rules` içeriğini Firebase Console → Firestore → Rules'a yapıştırıp **Publish** de. Storage'ı hiç açma, `storage.rules` dosyası silindi.

## 6. Yayınla ve dene
1. `deploy.yml` akışını çalıştır (iki Cloudinary değişkeni build'e girer).
2. Giriş yap, profilinde **Fotoğraf yükle** ile bir resim seç, kaydet, sayfayı yenile.
3. İlan ver, 2-3 fotoğraf ekle, yayınla, yenile.
4. Actions → **Cloudinary cleanup** → **Run workflow** (Dry run açık) ile ne silineceğini gör. Sorun yoksa kapatıp çalıştır. Zamanlanmış çalışma her gece 03:17 UTC'de olur.

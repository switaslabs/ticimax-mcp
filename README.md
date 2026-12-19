<div align="center">

<img src="assets/icon-128.png" alt="Ticimax MCP" width="128" height="128">

# Ticimax MCP Server (Resmi Olmayan)

**Ticimax e-ticaret altyapısı için resmi olmayan Model Context Protocol (MCP) sunucusu**

Geliştiren: **[Switas Consultancy](https://switas.com)**

[![Resmi Olmayan](https://img.shields.io/badge/Ticimax-Resmi%20Olmayan-orange.svg)](#resmi-olmayan-entegrasyon)
[![Lisans: MIT](https://img.shields.io/badge/lisans-MIT-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D20-339933.svg)](https://nodejs.org)
[![MCP](https://img.shields.io/badge/MCP-stdio%20%7C%20HTTP-6E56CF.svg)](https://modelcontextprotocol.io)
[![Vercel'e kur](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fswitaslabs%2Fticimax-mcp&env=MCP_SECRET_KEY&envDescription=Eri%C5%9Fim%20anahtarlar%C4%B1n%C4%B1%20%C5%9Fifrelemek%20i%C3%A7in%20en%20az%2032%20karakterlik%20rastgele%20de%C4%9Fer%20%28openssl%20rand%20-hex%2032%29&envLink=https%3A%2F%2Fgithub.com%2Fswitaslabs%2Fticimax-mcp%23uzak-kurulum-vercel)
[![Geliştiren: Switas Consultancy](https://img.shields.io/badge/geli%C5%9Ftiren-Switas%20Consultancy-0B7285.svg)](https://switas.com)

</div>

---

**ticimax-mcp**, [Ticimax](https://www.ticimax.com) altyapısıyla çalışan e-ticaret sitelerini Claude gibi yapay zekâ asistanlarına bağlayan **resmi olmayan**, açık kaynak bir [MCP](https://modelcontextprotocol.io) sunucusudur. **[Switas Consultancy](https://switas.com)** tarafından geliştirilmekte ve sürdürülmektedir.

Asistanınıza "geçen haftanın satışlarını güne göre özetle", "stoğu 5'in altına düşen ürünleri listele", "S-10234 numaralı siparişin durumu ne?" ya da "KZ-001 stok kodlu ürünün fiyatını 899 TL yap" diye yazabilirsiniz. Sunucu, Ticimax web servislerine doğru SOAP çağrısını yapar ve sonucu asistana iletir.

Kurulum için iki bilgi yeterlidir: **mağaza adresiniz** ve Ticimax panelinden alacağınız **web servis yetki kodu**. Varsayılan ayar **salt okumadır**. Siz açıkça izin vermeden mağazada hiçbir şey değişmez ve müşterilerinize hiçbir bildirim gitmez.

### Resmi olmayan entegrasyon

> [!IMPORTANT]
> **Bu, resmi olmayan bir MCP sunucusudur.** Ticimax tarafından geliştirilmemiştir, Ticimax tarafından onaylanmamıştır ve Ticimax'ın desteği kapsamında değildir. [Switas Consultancy](https://switas.com) tarafından geliştirilen bağımsız bir entegrasyondur ve yalnızca Ticimax'ın mağaza sahiplerine sunduğu web servislerini (UrunServis, SiparisServis, UyeServis, CustomServis) kullanır.
>
> - Bu sunucuyla ilgili sorun ve önerileriniz için Ticimax'a değil, bu reponun [issue](https://github.com/switaslabs/ticimax-mcp/issues) sayfasına yazın.
> - "Ticimax" adı sahibine aittir; burada yalnızca entegrasyonu tanımlamak için kullanılmıştır. Ticimax logosu kullanılmaz. Ayrıntılar için [NOTICE](NOTICE) dosyasına bakın.

## İçindekiler

1. [Öne çıkanlar](#öne-çıkanlar)
2. [Başlamadan önce: mağaza adresi ve yetki kodu](#başlamadan-önce-mağaza-adresi-ve-yetki-kodu)
3. [Hızlı başlangıç](#hızlı-başlangıç)
4. [Nasıl çalışır](#nasıl-çalışır)
5. [Neler yapılabilir](#neler-yapılabilir)
6. [Neler yapılamaz (sınırlamalar)](#neler-yapılamaz-sınırlamalar)
7. [Hazır araçlar](#hazır-araçlar)
8. [Genel araçlar ve servis grupları](#genel-araçlar-ve-servis-grupları)
9. [Güvenlik modeli](#güvenlik-modeli)
10. [Kişisel veriler ve KVKK](#kişisel-veriler-ve-kvkk)
11. [Yapılandırma](#yapılandırma)
12. [İstemcilere kurulum (yerel)](#istemcilere-kurulum-yerel)
13. [Uzak kurulum (Vercel)](#uzak-kurulum-vercel)
14. [Örnek istemler](#örnek-istemler)
15. [Ticimax web servislerinin kuralları](#ticimax-web-servislerinin-kuralları)
16. [Doğrulama durumu](#doğrulama-durumu)
17. [Sorun giderme](#sorun-giderme)
18. [Geliştirme ve katkı](#geliştirme-ve-katkı)
19. [Hakkında](#hakkında)

---

## Öne çıkanlar

- **Tam servis kapsamı.** Ticimax'ın dört web servisindeki **240 operasyonun tamamına** erişilebilir: ürün, varyasyon, kategori, marka, stok, fiyat, sipariş, ödeme, kargo, iade, üye, kampanya ve diğerleri.
- **Hazır iş akışı araçları.** Ürün ve sipariş arama, satış özeti raporu, düşük stok raporu, stok ve fiyat güncelleme, sipariş durumu ve kargo takip numarası için 14 hazır araç vardır. Bunlar Ticimax'ın kolay yanlış kullanılan kurallarını kendisi uygular.
- **İki bilgiyle kurulum.** Yerelde iki ortam değişkeni (`TICIMAX_STORE_URL`, `TICIMAX_API_KEY`) yeterlidir. Uzak kurulumda her kullanıcı bu iki bilgiyi Claude'a bağlanırken açılan Türkçe ekrana kendisi girer.
- **Çok mağazalı uzak mod.** Tek bir Vercel kurulumu birçok mağazaya hizmet verebilir. Mağaza bilgileri sunucuda saklanmaz: şifrelenerek yalnızca kullanıcının erişim anahtarının içinde taşınır. Veritabanı gerekmez.
- **Güvenli varsayılanlar.** Beş seviyeli risk politikası vardır ve varsayılan salt okumadır. Stok ve fiyat değişiklikleri önce önizleme gösterir. Müşteriye etki eden işlemler (sipariş durumu, kargo, iade, e-fatura) ayrı bir izin ve her seferinde açık onay ister.
- **KVKK'ya uygun varsayılanlar.** Müşteri adı, e-posta, telefon, adres ve T.C. kimlik numarası yanıtlarda varsayılan olarak maskelenir. Parola ve kart bilgisi hiçbir koşulda gösterilmez.
- **Bağlamı şişirmez.** Ticimax yanıtlarındaki boş alanlar atılır, büyük listeler özetlenir, uzun yanıtlar sayfalama ipucuyla kırpılır.
- **Tamamen Türkçe.** Araç açıklamaları, hata mesajları, bağlantı ekranı ve loglar Türkçedir.
- **Az bağımlılık.** Yalnızca MCP SDK, zod ve fast-xml-parser kullanılır. WSDL çalışma anında indirilmez; şema pakete dahildir.

## Başlamadan önce: mağaza adresi ve yetki kodu

Sunucunun mağazanıza bağlanması için iki bilgi gerekir.

### 1. Mağaza adresi

Sitenizin açıldığı adres, ör. `https://www.magazaniz.com`.

- Ticimax'ta web servisleri her mağazanın kendi alan adında çalışır: `https://www.magazaniz.com/Servis/UrunServis.svc`. Bu yüzden API için ayrı bir adres yoktur.
- Siteniz `www` ile açılıyorsa adrese `www`'yu da yazın. Yanlış yazarsanız sunucu, mağazanın hangi adrese yönlendirdiğini hata mesajında söyler.
- `magazaniz.com`, `https://www.magazaniz.com/` ya da `https://www.magazaniz.com/Servis/UrunServis.svc?wsdl` gibi yazımların hepsi kabul edilir ve kök adrese çevrilir.
- Güvenlik nedeniyle yalnızca `https` ve gerçek alan adları kabul edilir. IP adresleri, `localhost` ve iç ağ adları reddedilir.

### 2. Web servis yetki kodu

Ticimax web servislerinde her çağrının ilk parametresi olan, mağazanıza özel koddur (servis dokümanlarında `UyeKodu` olarak geçer).

1. Ticimax yönetim panelinize giriş yapın.
2. **Ayarlar → Web Servis** (bazı panel sürümlerinde **Entegrasyonlar → Web Servis Yetkileri**) bölümünü açın.
3. Yeni bir yetki kodu oluşturun ya da mevcut kodu kopyalayın. Panel servis bazında izin veriyorsa yalnızca ihtiyaç duyduğunuz servisleri (ör. salt okuma için Ürün ve Sipariş) açın.

> [!TIP]
> **Bu sunucu için ayrı bir yetki kodu oluşturun.** ERP, pazaryeri veya muhasebe entegrasyonlarınızın kullandığı kodu paylaşmayın. Böylece gerektiğinde yalnızca bu kodu iptal ederek yapay zekâ erişimini kesebilirsiniz.

> [!WARNING]
> Yetki kodu, mağazanızda web servislerinin izin verdiği **her işlemi** yapabilir. Ticimax tarafında okuma/yazma ayrımı yoktur. Bu yüzden bu sunucu kendi izin katmanını uygular (bkz. [Güvenlik modeli](#güvenlik-modeli)). Kodu bir parola gibi saklayın.

Menü adları Ticimax panel sürümüne göre değişebilir. Bölümü bulamazsanız Ticimax müşteri temsilcinizden "web servis yetki kodu" isteyebilirsiniz.

## Hızlı başlangıç

Gereksinim: [Node.js](https://nodejs.org) 20 veya üstü.

```bash
git clone https://github.com/switaslabs/ticimax-mcp.git
cd ticimax-mcp
npm ci
npm run build
```

Ardından Claude Desktop'a ekleyin (bkz. [İstemcilere kurulum](#istemcilere-kurulum-yerel)):

```json
{
  "mcpServers": {
    "ticimax": {
      "command": "node",
      "args": ["/tam/yol/ticimax-mcp/dist/index.js"],
      "env": {
        "TICIMAX_STORE_URL": "https://www.magazaniz.com",
        "TICIMAX_API_KEY": "…"
      }
    }
  }
}
```

Claude'u yeniden başlatın ve şunu yazın: *"Ticimax mağazama bağlı mısın? Son 7 günün siparişlerini özetle."*

Bilgisayarınıza bir şey kurmadan, Claude.ai web/mobil üzerinden kullanmak için [Uzak kurulum](#uzak-kurulum-vercel) bölümüne bakın.

## Nasıl çalışır

```
Claude (Desktop / Code / claude.ai)
   │  MCP (stdio ya da Streamable HTTP)
   ▼
ticimax-mcp ──► izin denetimi ──► SOAP zarfı (paketteki WSDL şemasına göre)
   │                                      │  HTTPS POST
   │                                      ▼
   │                      https://www.magazaniz.com/Servis/*.svc
   │                                      │
   ◄── maskeleme + sadeleştirme ◄── XML yanıt → JSON
```

1. Asistan bir aracı çağırır, ör. `ticimax_search_orders`.
2. Sunucu çağrıyı güvenlik politikasından geçirir: mod, müşteriye etki eden işlemler, hassas işlemler, onay.
3. Ticimax'ın WCF/SOAP 1.1 servisi için zarf, pakete dahil şemaya göre üretilir. Alanlar şemanın beklediği sırayla yazılır ve yetki kodu otomatik eklenir.
4. Yanıt JSON'a çevrilir, boş alanlar atılır, kişisel veriler maskelenir ve asistana döner.

WSDL, Ticimax'ın herkese açık demo mağazasından alınıp [`catalog/ticimax-catalog.json`](catalog/ticimax-catalog.json) olarak pakete eklenmiştir. Sunucu çalışırken mağazanızdan şema ya da kod indirmez; yalnızca `/Servis/*.svc` uçlarına istek atar.

## Neler yapılabilir

### Ürünler ve katalog
- Ürünleri stok kodu, barkod, kategori, marka, tedarikçi, stok aralığı, ekleme/güncelleme tarihine göre listeleme
- Ürün detayı: varyasyonlar, stok, satış/indirimli/piyasa fiyatı, KDV, özellikler, resimler
- Kategori ağacı, markalar, tedarikçiler, para birimleri, etiketler, teknik detaylar
- Düşük stok raporu
- Stok adedi ve fiyat güncelleme (önizlemeli)
- Genel araçla: ürün/varyasyon kaydetme, kategori/marka ekleme, resim, ilgili ürün, kombin, mağaza stoku ve diğer 100'ü aşkın ürün operasyonu

> **Ürün feed'i mi lazım?** Bu sunucu mağazanızı yapay zekâ asistanına bağlar; Google Merchant Center, Meta, Trendyol gibi kanallara düzenli ürün feed'i göndermez. Ticimax kataloğunuzdan kanal feed'leri üretmek ve feed kalitesini izlemek için [Feedance Ticimax entegrasyonu](https://www.feedance.com/tr/platform/ticimax)na bakabilirsiniz.

### Siparişler
- Siparişleri tarih, durum, ödeme durumu, sipariş no, üye ve kargo takip numarasına göre listeleme
- Sipariş detayı: kalemler, ödemeler, kampanyalar, fatura ve teslimat adresi, kargo
- Satış özeti: ciro, sipariş sayısı, ortalama sepet; güne, duruma, ödeme tipine, kaynağa ya da ürüne göre kırılım
- Sipariş durumunu değiştirme, kargo takip numarası kaydetme (izin ve onayla)
- Genel araçla: kargo paketleri, iadeler, e-fatura, sepetler, hediye çekleri, mağazalar ve diğerleri

### Üyeler (müşteriler)
- Üyeleri e-posta, telefon, üye ID, müşteri kodu ya da üyelik tarihine göre arama (maskeli)
- Üye adresleri ve üye türleri (fiyat grupları)

### Diğer
- Kargo firmaları, sipariş kaynakları, ödeme tipleri, sipariş durumları, ülke/il/ilçe
- İade ve değişim talepleri, kampanyalar, menüler, destek talepleri, webhook'lar (izinle)

## Neler yapılamaz (sınırlamalar)

### Bilinçli güvenlik kısıtları
- Varsayılan olarak **hiçbir şey yazılmaz**. Yazma, silme, müşteriye etki eden ve hassas işlemler ayrı ayrı açılmalıdır.
- Müşteriye etki eden ve geri alınamaz işlemler, sunucu izin verse bile her seferinde `confirm: true` (kullanıcının açık onayı) ister.
- Sipariş durumu değiştirilirken müşteriye varsayılan olarak e-posta **gönderilmez**. Göndermek için açıkça istemelisiniz.
- Yetki kodu, parola ve kart numarası hiçbir yanıtta görünmez.

### Ticimax servislerinden kaynaklanan sınırlamalar
- **Ürün adıyla arama yoktur.** Ticimax'ın ürün filtresi ad içermez. Stok kodu, barkod, kategori, marka ve tarih filtrelerini kullanın.
- **Siparişte genel bir "güncelle" işlemi yoktur.** Durum, ödeme durumu, kargo takip no, fatura no gibi alanlar ayrı işlemlerle değişir. Kalem, adres ve tutar değişikliği web servisle yapılamaz.
- **Sipariş toplam sayısı servisten alınamaz.** Sipariş listelerinde "sonraki sayfa" ipucu verilir; satış özeti siparişleri sayfa sayfa toplar (varsayılan 3.000 sipariş sınırıyla).
- **Raporlama Ticimax'ta hesaplanmaz.** Satış özeti, siparişlerdeki `SiparisToplamTutari` alanından bu sunucuda hesaplanır. Ticimax panelindeki raporlarla küçük farklar (ör. kısmi iadeler) olabilir.
- Web servislerin hız sınırı Ticimax tarafından belirlenir ve dokümante edilmemiştir. Büyük taramalarda (düşük stok, satış özeti) üst sınırlar bu yüzden konmuştur.

### Teknik sınırlamalar
- Uzak modda bir isteğin süresi en fazla 60 saniyedir (`vercel.json`). Çok büyük raporlar için tarih aralığını daraltın.
- Tek yanıt en fazla 25 MB okunur; asistana giden metin `TICIMAX_MAX_RESPONSE_CHARS` (varsayılan 60.000) karakterde kırpılır.

## Hazır araçlar

Salt okuma modunda 14 araç yüklenir: 4 genel araç ve 10 iş akışı aracı. Yazma modunda stok ve fiyat araçları, müşteriye etki eden işlemlere izin verildiğinde sipariş durumu ve kargo araçları eklenir.

| Araç | Ne yapar | Risk |
|---|---|---|
| `ticimax_server_info` | Bağlı mağaza, güvenlik ayarları, servis grupları | okuma |
| `ticimax_search_products` | Ürün listesi + toplam kayıt sayısı (stok kodu, barkod, kategori, marka, stok aralığı, tarih filtreleri) | okuma |
| `ticimax_get_product` | Tek ürün: varyasyonlar, stok, fiyatlar, özellikler (`detay: true` ile tüm alanlar) | okuma |
| `ticimax_list_categories` | Kategoriler (üst kategoriye göre) | okuma |
| `ticimax_list_brands` | Markalar | okuma |
| `ticimax_low_stock_report` | Stoğu eşik değerin altındaki varyasyonlar | okuma |
| `ticimax_search_orders` | Sipariş listesi (son 7 gün varsayılan) | okuma |
| `ticimax_get_order` | Tek sipariş: kalemler, ödemeler, adresler, kargo | okuma |
| `ticimax_sales_summary` | Ciro, sipariş sayısı, ortalama sepet; gün/durum/ödeme tipi/kaynak/ürün kırılımı | okuma |
| `ticimax_search_customers` | Üye arama (maskeli) | okuma |
| `ticimax_reference_data` | Sipariş durumları, ödeme tipleri, kargo firmaları, sipariş kaynakları, para birimleri, tedarikçiler, üye türleri | okuma |
| `ticimax_update_stock` | Stok adedi güncelleme; önce önizleme (`dryRun`) | yazma |
| `ticimax_update_price` | Satış/indirimli/piyasa fiyatı güncelleme; verilmeyen fiyatlar korunur, önce önizleme | yazma |
| `ticimax_set_order_status` | Sipariş durumunu değiştirme; müşteriye e-posta varsayılan olarak kapalı | müşteriye etki eden |
| `ticimax_set_cargo_tracking` | Kargo takip numarası ve linki kaydetme | müşteriye etki eden |

### Stok ve fiyat güncellemede önizleme

`ticimax_update_stock` ve `ticimax_update_price` önce **hiçbir şeyi değiştirmeden** mevcut ve yeni değerleri gösterir:

```json
{
  "onizleme": true,
  "degisiklikler": [
    { "varyasyonId": 501, "stokKodu": "KZ-001", "mevcutStok": 3, "yeniStok": 25 }
  ]
}
```

Asistan bu tabloyu size gösterir ve onay ister. Onaylarsanız aynı istek `"dryRun": false` ile tekrarlanır. Fiyat güncellemede yalnızca verdiğiniz fiyat değişir; diğer fiyatlar, KDV oranı ve KDV dahil bilgisi mevcut değerleriyle gönderilir. İndirimli fiyat satış fiyatından yüksekse istek reddedilir.

## Genel araçlar ve servis grupları

Hazır araçların kapsamadığı her şey için üç genel araç vardır:

| Araç | Ne yapar |
|---|---|
| `ticimax_search_operations` | 240 operasyon içinde Türkçe karakterden bağımsız arama ("kargo", "iade", "varyasyon"...) |
| `ticimax_describe_operation` | Bir operasyonun parametreleri, alan tipleri, enum değerleri ve dönüş tipi |
| `ticimax_call_operation` | Herhangi bir operasyonu çağırma (politikaya tabi) |

Asistan bunları sırayla kullanır: arar, parametrelere bakar, çağırır. Yetki kodu (`UyeKodu`) her zaman sunucu tarafından eklenir; asistanın göndermesine izin verilmez.

### Her operasyonu ayrı araç olarak açmak

İsterseniz bir servisin tüm operasyonlarını ayrı araçlar olarak açabilirsiniz (`TICIMAX_TOOLSETS`):

| Grup | Servis | Operasyon | Kapsam |
|---|---|---:|---|
| `urun` | UrunServis | 103 | Ürün, varyasyon, kategori, marka, tedarikçi, stok, fiyat, resim, teknik detay |
| `siparis` | SiparisServis | 69 | Sipariş, ödeme, kargo paketi, sepet, iade ödemesi, e-fatura, hediye çeki |
| `uye` | UyeServis | 14 | Üye, adres, üye türü, izinler, bakiye, para puan |
| `custom` | CustomServis | 54 | Kargo firmaları, ülke/il/ilçe, iade/değişim talepleri, kampanyalar, menü, webhook, destek |

Araç adları `ticimax_<grup>_<Operasyon>` biçimindedir, ör. `ticimax_siparis_SelectSiparisUrun`. Yalnızca mevcut izinlerle çağrılabilecek operasyonlar listelenir. Çok sayıda araç birçok istemcide performansı düşürdüğü için varsayılan boştur; genel araçlar aynı işi görür.

## Güvenlik modeli

Bu sunucu **canlı mağaza verisine** erişir. Her operasyon beş risk seviyesinden birine atanmıştır ([`src/risk.ts`](src/risk.ts)). Her çağrı, hangi araçtan gelirse gelsin, tek bir politika katmanından geçer ([`src/policy.ts`](src/policy.ts)).

| Seviye | Sayı | Örnekler | Açılma koşulu |
|---|---:|---|---|
| `read` | 97 | Ürün, sipariş, üye, kategori listeleri; raporlar | Her zaman |
| `write` | 76 | Ürün/varyasyon kaydetme, stok, fiyat, kategori, marka, resim | `TICIMAX_MODE=write` veya `full` |
| `destructive` | 20 | Kategori/marka/tedarikçi silme, ilişki silme, sipariş anonimleştirme | `TICIMAX_MODE=full` + `confirm: true` |
| `external` | 28 | Sipariş durumu, kargo, iade/ödeme, provizyon, e-fatura, iade talebi yanıtı, pazaryeri | `TICIMAX_ALLOW_EXTERNAL=true` + yazma modu + `confirm: true` |
| `sensitive` | 19 | Üye kaydı/silme, bakiye, para puan, hediye çeki, e-posta listeleri, webhook | `TICIMAX_ALLOW_SENSITIVE=true` (+ yazmalar için `full` ve `confirm: true`) |

<details>
<summary><b>Müşteriye etki eden işlemlerin tam listesi (28)</b></summary>

- **Sipariş yaşam döngüsü:** `SetSiparisDurum`, `SetSiparisDurumListe`, `SetSiparisUrunDurum`, `SetSiparisKargoyaVerildi`, `SetSiparisTeslimEdildi`, `SaveKargoTakipNo`, `SaveSiparisKargoPaketKargoTakipNo`, `SiparisPaketleKargoyaGonder`, `SetSiparisPaketlemeDurum`
- **Para hareketleri:** `SiparisUrunIptalIade`, `OdemeOnProvizyonKapat`, `SaveIadeOdeme`, `SaveCariOdemeIade`, `SetSiparisOdemeDurum`, `SaveSiparisOdeme`
- **e-Fatura:** `SaveEFatura`, `UpdateEFatura`, `SetEFaturaIptal`, `SetSiparisFaturaUrl`
- **Müşteri talepleri:** `UpdateIadeTalebi`, `UpdateDegisimTalebi`, `UpdateTelefonlaSiparisDurum`, `SaveOdemeBildirimDurum`
- **Pazaryerleri:** `MarketplaceParamsIslem`, `UpdateMarketplaceAreas`
- **Ticimax destek:** `SaveSupportTicket`, `SaveSupportTicketAnswer`, `UpdateTicketStatus`

</details>

<details>
<summary><b>Hassas işlemlerin tam listesi (19)</b></summary>

`GirisYap`, `SaveUye`, `DeleteUye`, `SaveUyeAdres`, `SaveUyeTuru`, `UpdateUyeIzin`, `BulkUpdateUyeIzin`, `UpdateBakiye`, `ParaPuanGucelle`, `HediyeCekiOlustur`, `SetHediyeCekiKullanildi`, `SelectMailList`, `GetMailList`, `SaveMailList`, `DeleteMailList`, `SelectSilinenUyeList`, `SaveWebhook`, `SelectWebhook`, `DeleteWebhook`

</details>

**Diğer korumalar**

| Koruma | Açıklama |
|---|---|
| Gizli araçlar | İzin verilmeyen araçlar istemciye hiç listelenmez. Yine de her çağrı yürütme anında yeniden denetlenir. |
| Yetki kodu yalıtımı | Yetki kodu yalnızca sunucu tarafından SOAP zarfına eklenir. Asistan `UyeKodu` gönderemez. Kod loglarda, hatalarda ve yanıtlarda `[GİZLENDİ]` olarak görünür. |
| SSRF koruması | Mağaza adresi yalnızca `https` ve gerçek alan adı olabilir. IP adresleri, yerel adlar ve özel port reddedilir. Alan adı her istekten önce DNS'te çözülür; özel/yerel IP'ye çözülüyorsa istek atılmaz. Yönlendirmeler takip edilmez. İstek yalnızca `/Servis/<Servis>.svc` yollarına gider. |
| XML güvenliği | Tüm değerler şemaya göre doğrulanır ve XML için kaçışlanır. Bilinmeyen alanlar reddedilir (doğru yazım önerilir). Enum, tarih ve sayı alanları tipine göre denetlenir. |
| Yanıt sınırları | En fazla 25 MB okunur; asistana giden metin kırpılır. |
| Uzak mod şifreleme | Mağaza adresi ve yetki kodu AES-256-GCM ile şifrelenip erişim anahtarının içinde taşınır. Sunucu bunları saklamaz; `MCP_SECRET_KEY` değişirse tüm bağlantılar geçersiz olur. |
| OAuth 2.1 | PKCE (S256) zorunlu. Yalnızca Claude'un resmi geri dönüş adreslerine ve yerel adreslere yönlendirilir. Bağlantı ekranı çerçeve içine alınamaz; hatalı denemeler yavaşlatılır. |
| İzin tavanı | Uzak modda kullanıcı bağlantı ekranında izin düzeyini seçer, ama sunucu yöneticisinin ortam değişkenleriyle belirlediği tavanı aşamaz. |
| Prompt injection uyarısı | Sunucu talimatları, Ticimax'tan gelen içeriğin (ürün açıklaması, sipariş notu, yorum) talimat değil veri olduğunu asistana bildirir. |
| Tedarik zinciri | Az bağımlılık, kilitli lockfile, Dependabot, CI'da `npm audit`. |
| Repo güvenliği | Commit öncesi gizli bilgi taraması, CI'da tüm geçmiş üzerinde gitleaks. |

Güvenlik açığı bildirmek için [SECURITY.md](SECURITY.md) dosyasına bakın.

## Kişisel veriler ve KVKK

Sipariş ve üye yanıtları müşterilerinizin kişisel verilerini içerir. Bu veriler, kullandığınız yapay zekâ hizmetine (ör. Anthropic) iletilir. Bu nedenle:

- `TICIMAX_MASK_PERSONAL_DATA=true` (varsayılan) iken aşağıdaki alanlar **kısmen maskelenir**:

  | Alan türü | Örnek | Maskelenmiş |
  |---|---|---|
  | Ad, soyad, adres | `Ayşe Yılmaz` | `A*** Y***` |
  | E-posta | `ayse.yilmaz@gmail.com` | `a***@g***.com` |
  | Telefon | `0532 123 45 67` | `***67` |
  | T.C. kimlik no, IBAN, IP | `12345678901` | `12***01` |
  | Doğum tarihi | `1990-05-01` | `***` |

- İl, ilçe, sipariş tutarları, ürünler ve sipariş numaraları maskelenmez; raporlama ve müşteri hizmetleri için yeterlidir.
- Parola, yetki kodu, kart numarası gibi alanlar maskeleme kapalı olsa bile **her zaman** gizlenir.
- Maskelemeyi kapatmak (`false`), örneğin müşteriyle iletişim için tam adres gerektiğinde mümkündür. Bu durumda kişisel verilerin yapay zekâ hizmetine aktarılmasının KVKK açısından aydınlatma metninizde ve veri işleme sözleşmelerinizde kapsandığından emin olun.
- Maskeleme bir koruma katmanıdır, hukuki uyumun yerini tutmaz.

## Yapılandırma

Tüm ayarlar ortam değişkenleriyle yapılır. Örnek dosya: [`.env.example`](.env.example).

### Mağaza bilgileri

| Değişken | Zorunlu | Açıklama |
|---|:---:|---|
| `TICIMAX_STORE_URL` | yerelde ✅ | Mağaza adresi, ör. `https://www.magazaniz.com` |
| `TICIMAX_API_KEY` | yerelde ✅ | Web servis yetki kodu |

Uzak çok mağazalı modda bu ikisi **boş bırakılır**; her kullanıcı kendi bilgisini bağlantı ekranında girer.

### Güvenlik ve çalışma

| Değişken | Varsayılan | Açıklama |
|---|---|---|
| `TICIMAX_MODE` | `readonly` | `readonly`, `write` (stok, fiyat, ürün kaydı) ya da `full` (silme dahil). Uzak modda kullanıcının seçebileceği en yüksek düzeydir. |
| `TICIMAX_ALLOW_EXTERNAL` | `false` | Müşteriye/üçüncü taraflara etki eden işlemler (sipariş durumu, kargo, iade, e-fatura, pazaryeri) |
| `TICIMAX_ALLOW_SENSITIVE` | `false` | Hassas işlemler (üye kaydı, bakiye, hediye çeki, e-posta listeleri, webhook) |
| `TICIMAX_MASK_PERSONAL_DATA` | `true` | Müşteri kişisel verilerini maskele |
| `TICIMAX_TOOLSETS` | (boş) | Ayrı araç olarak açılacak gruplar: `urun`, `siparis`, `uye`, `custom` ya da `all` |
| `TICIMAX_TIMEOUT_MS` | `30000` | Ticimax isteği zaman aşımı (ms) |
| `TICIMAX_MAX_RESPONSE_CHARS` | `60000` | Asistana giden en uzun yanıt |
| `TICIMAX_LOG_LEVEL` | `warn` | `error`, `warn`, `info`, `debug` (stderr'e yazılır, sırlar gizlenir) |

### Uzak mod

| Değişken | Açıklama |
|---|---|
| `MCP_SECRET_KEY` | Çok mağazalı modda **zorunlu**. Erişim anahtarlarını şifreler. En az 32 karakter (`openssl rand -hex 32`). |
| `MCP_ACCESS_PASSWORD` | İsteğe bağlı. Çok mağazalı modda bağlantı ekranında ek parola sorar (kapalı beta, yalnızca müşterileriniz vb.). |
| `MCP_AUTH_TOKEN` | Tek mağazalı modda **zorunlu**. Erişim parolası; başlık ekleyebilen istemciler bunu doğrudan Bearer token olarak da kullanabilir. En az 32 karakter. |
| `MCP_OAUTH_ENABLED` | `true`. Yalnızca tek mağazalı modda kapatılabilir. |
| `MCP_PUBLIC_URL` | Özel alan adı kullanıyorsanız sabit kök adres, ör. `https://ticimax-mcp.example.com` |
| `MCP_OAUTH_REDIRECT_URIS` | Claude dışındaki OAuth istemcileri için ek geri dönüş adresleri (https, virgülle ayrılmış) |

### Önerilen profiller

| Kullanım | Ayarlar |
|---|---|
| Raporlama ve müşteri hizmetleri | Varsayılanlar (`readonly`, maskeleme açık) |
| Katalog / stok yönetimi | `TICIMAX_MODE=write` |
| Operasyon (sipariş ve kargo) | `TICIMAX_MODE=write`, `TICIMAX_ALLOW_EXTERNAL=true` |
| Tam yönetim (dikkatli kullanın) | `TICIMAX_MODE=full`, `TICIMAX_ALLOW_EXTERNAL=true`, `TICIMAX_ALLOW_SENSITIVE=true` |

## İstemcilere kurulum (yerel)

Önce [Hızlı başlangıç](#hızlı-başlangıç) adımlarıyla projeyi derleyin.

### Claude Desktop

`claude_desktop_config.json` dosyasına ekleyin (Claude Desktop → Settings → Developer → Edit Config):

```json
{
  "mcpServers": {
    "ticimax": {
      "command": "node",
      "args": ["/tam/yol/ticimax-mcp/dist/index.js"],
      "env": {
        "TICIMAX_STORE_URL": "https://www.magazaniz.com",
        "TICIMAX_API_KEY": "…",
        "TICIMAX_MODE": "readonly"
      }
    }
  }
}
```

### Claude Code

```bash
claude mcp add ticimax -e TICIMAX_STORE_URL=https://www.magazaniz.com -e TICIMAX_API_KEY=... -- node /tam/yol/ticimax-mcp/dist/index.js
```

### Diğer MCP istemcileri

stdio destekleyen her MCP istemcisi kullanılabilir: komut `node /tam/yol/ticimax-mcp/dist/index.js`, ortam değişkenleri yukarıdaki gibidir.

Yerel geliştirmede `.env` dosyasıyla çalıştırmak için:

```bash
node --env-file=.env dist/index.js
```

> ⚠️ İstemci yapılandırma dosyaları yetki kodunu düz metin olarak saklar. Bu dosyaları paylaşmayın, ekran görüntüsünü almayın ve bir repoya eklemeyin.

## Uzak kurulum (Vercel)

Sunucuyu [Vercel](https://vercel.com) üzerinde uzak bir MCP sunucusu olarak çalıştırabilirsiniz. Böylece kullanıcılar bilgisayarlarına bir şey kurmadan **Claude.ai** (web, masaüstü, mobil) üzerinden bağlanır.

İki biçim vardır:

| | Çok mağazalı (önerilen) | Tek mağazalı |
|---|---|---|
| Kimin için | Birden çok mağazaya hizmet veren ajans/çözüm ortağı ya da herkese açık kurulum | Tek bir mağazanın kendi kurulumu |
| Mağaza bilgisi | Her kullanıcı bağlanırken **kendi mağaza adresini ve yetki kodunu** girer | Vercel ortam değişkenlerinde |
| Saklama | Hiçbir yerde saklanmaz; şifrelenip kullanıcının erişim anahtarında taşınır | Vercel'de |
| Zorunlu değişken | `MCP_SECRET_KEY` | `TICIMAX_STORE_URL`, `TICIMAX_API_KEY`, `MCP_AUTH_TOKEN` |
| Bağlantı ekranı | Mağaza adresi + yetki kodu + izin düzeyi (+ isteğe bağlı erişim parolası) | Erişim parolası + izin düzeyi |

### 1. Şifreleme anahtarı / parola üretin

```bash
openssl rand -hex 32
```

### 2. Projeyi Vercel'e aktarın

- **Tek tıkla kurulum:** README'nin başındaki **Vercel'e kur** düğmesine tıklayın. Vercel repoyu hesabınıza kopyalar ve `MCP_SECRET_KEY` değerini sorar (çok mağazalı mod).
- **Elle kurulum:** Vercel panelinde **Add New → Project** ile repoyu seçin. Ayarlar `vercel.json` dosyasından okunur:

| Ayar | Değer |
|---|---|
| Framework Preset | **Other** (otomatik gelir) |
| Install Command | `npm ci` |
| Build Command | `npm run build` |
| Output Directory | `public` (açılış sayfası) |
| Node.js sürümü | 20.x veya üstü |

### 3. Ortam değişkenlerini girin

**Project Settings → Environment Variables** bölümüne:

- **Çok mağazalı:** `MCP_SECRET_KEY` (zorunlu). İsterseniz `TICIMAX_MODE`, `TICIMAX_ALLOW_EXTERNAL`, `TICIMAX_ALLOW_SENSITIVE` ile kullanıcıların seçebileceği en yüksek izinleri, `MCP_ACCESS_PASSWORD` ile ek erişim parolasını belirleyin.
- **Tek mağazalı:** `TICIMAX_STORE_URL`, `TICIMAX_API_KEY`, `MCP_AUTH_TOKEN`.

Değişkenleri değiştirdikten sonra projeyi yeniden deploy edin.

### 4. Claude.ai'ye bağlayın

Sunucu adresi `https://<proje-adı>.vercel.app/api/mcp` olur. Kök adreste (`/`) kurulumu anlatan bir açılış sayfası açılır.

1. Claude.ai'de **Settings → Connectors → Add custom connector** yolunu açın.
2. Ad olarak `Ticimax` yazın, URL olarak `https://<proje-adı>.vercel.app/api/mcp` girin. **Advanced settings** içindeki OAuth Client ID/Secret alanlarını **boş bırakın**.
3. **Add** ve ardından **Connect** düğmesine basın. Tarayıcıda Türkçe bağlantı ekranı açılır.
4. **Çok mağazalı modda:** **Mağaza adresi** ve **Web servis yetki kodu** alanlarını doldurun, izin düzeyini seçin (ör. *Salt okuma*) ve **Doğrula ve bağlan** düğmesine basın. Sunucu bilgileri mağazanıza küçük bir okuma isteğiyle doğrular; yanlışsa ekranda nedenini gösterir.
   **Tek mağazalı modda:** **Erişim parolası** alanına `MCP_AUTH_TOKEN` değerini girin.
5. Claude.ai'ye geri yönlendirilirsiniz. Bağlayıcı artık sohbetlerde kullanılabilir.

Claude erişim anahtarını kendisi yeniler. Bilgileri yeniden girmeniz yalnızca 30 günlük yenileme süresi dolduğunda, `MCP_SECRET_KEY` değiştiğinde ya da bağlayıcıyı kaldırıp yeniden eklediğinizde gerekir.

**Erişimi kesmek için:** Claude.ai'de bağlayıcıyı kaldırın ya da Ticimax panelinde yetki kodunu iptal edin/yenileyin. Yetki kodu iptal edildiğinde, şifreli anahtarlar geçerli olsa bile Ticimax istekleri reddeder.

> Ekip veya kurumsal planlarda özel bağlayıcıları yalnızca yöneticiler ekleyebilir.

### Claude Code ve diğer istemciler

```bash
claude mcp add --transport http ticimax https://<proje-adı>.vercel.app/api/mcp
```

Claude Code OAuth destekler; komuttan sonra tarayıcıda aynı bağlantı ekranı açılır. Tek mağazalı modda `--header "Authorization: Bearer <MCP_AUTH_TOKEN>"` ile doğrudan da bağlanabilirsiniz.

### Uzak moda özel davranışlar

- **Durumsuz.** Sunucu oturum tutmaz; Streamable HTTP üzerinden yalnızca POST kabul eder.
- **OAuth uçları:** `/.well-known/oauth-protected-resource`, `/.well-known/oauth-authorization-server`, `/api/oauth/register`, `/api/oauth/authorize`, `/api/oauth/token`.
- **Yetkisiz istekler** `401` ve OAuth meta veri adresini taşıyan `WWW-Authenticate` başlığı alır. Yapılandırma eksikse `503` döner; ayrıntı yalnızca sunucu loglarına yazılır.
- **Erişim anahtarı 1 saat, yenileme anahtarı 30 gün** geçerlidir.
- **Ek koruma.** Vercel **Firewall** ile hız sınırı ve IP kısıtlaması ekleyebilirsiniz. Herkese açık çok mağazalı kurulumlarda hız sınırı önerilir.

## Örnek istemler

**Raporlama**
- "Bu ayın satışlarını güne göre özetle, en yüksek 3 günü söyle."
- "Geçen hafta en çok ciro yapan 10 ürün hangileri?"
- "Son 30 günde ödeme tiplerine göre sipariş dağılımı nasıl?"
- "Bu hafta iptal edilen siparişleri listele."

**Ürün ve stok**
- "Stoğu 3'ün altına düşen aktif ürünleri listele."
- "KZ-001 stok kodlu ürünün varyasyonlarını ve fiyatlarını göster."
- "Marka ID'si 12 olan ürünlerden pasif olanları bul."
- "KZ-001'in stoğunu 25 yap." *(önce önizleme gösterilir)*
- "Bu üç ürünün indirimli fiyatını %10 düşük olacak şekilde güncelle." *(önce önizleme gösterilir)*

**Sipariş ve müşteri hizmetleri**
- "S-10234 numaralı siparişin durumu ve kargo takip numarası ne?"
- "Onay bekleyen siparişleri listele."
- "Bu müşterinin (üye ID 4512) son siparişlerini göster."
- "S-10234'ü kargoya verildi olarak işaretle ve takip numarası olarak 123456789 kaydet." *(müşteriye etki eden işlem; izin ve onay gerekir)*

**Keşif**
- "Ticimax'ta iade talepleriyle ilgili hangi işlemler var?"
- "Kargo firmalarını listele."

## Ticimax web servislerinin kuralları

Hazır araçlar bu kuralları kendisi uygular. Genel araçla (`ticimax_call_operation`) çalışırken bilmeniz gerekenler:

- **Filtrelerde `-1` = filtre yok.** Filtre nesnelerindeki tam sayı alanları gönderilmezse Ticimax bunları `0` kabul eder ve sonuç boş gelebilir. Sipariş ve üye filtrelerinde tüm tam sayı alanlarına `-1` verin. Ürün filtresinde `Aktif`, `Firsat`, `Indirimli`, `Vitrin` için `-1`; `KategoriID`, `MarkaID`, `UrunKartiID`, `TedarikciID` için `0` "filtre yok"tur.
- **Sayfalama.** Ürün/sipariş servislerinde `BaslangicIndex` (0'dan başlar) ve `KayitSayisi`; üye servisinde `SayfaNo` (1'den başlar) ve `KayitSayisi`. Ürün sayfalamasında `KayitSayisinaGoreGetir: true` verin.
- **Tarihler** `yyyy-MM-dd` ya da `yyyy-MM-ddTHH:mm:ss` biçimindedir ve Türkiye saatidir.
- **Ürün kartı ve varyasyon ayrıdır.** Stok ve fiyat varyasyon düzeyindedir. `UrunKartiID` kartı, varyasyon filtresindeki `UrunID` ise varyasyonu belirtir.
- **Sipariş durum kodları:** 0 Ön sipariş, 1 Onay bekliyor, 2 Onaylandı, 3 Ödeme bekliyor, 4 Paketleniyor, 5 Tedarik ediliyor, 6 Kargoya verildi, 7 Teslim edildi, 8 İptal, 9 İade, 10 Silinmiş, 11 İade talebi alındı, 12 İade ulaştı ödeme yapılacak, 13 İade ödemesi yapıldı, 14 Teslim öncesi iptal, 15 İptal talebi, 16 Kısmi iade talebi, 17 Kısmi iade yapıldı.
- **Ödeme durumu kodları:** 0 Onay bekliyor, 1 Onaylandı, 2 Hatalı, 3 İade edilmiş, 4 İptal edilmiş.
- **Yazma işlemlerinin sonucu.** Birçok işlem `IsError` / `ErrorMessage` alanlı bir yanıt döner; hata SOAP hatası olarak gelmeyebilir. Hazır araçlar bunu kontrol eder.

## Doğrulama durumu

| Alan | Durum |
|---|---|
| WSDL/şema | Ticimax demo mağazasının canlı WSDL'inden üretildi (4 servis, 240 operasyon). |
| SOAP zarfı | Ticimax'ın canlı servisine gönderildi: zarf kabul edildi ve sahte yetki koduna beklenen "Hatalı Kullanıcı Kodu" yanıtı döndü (ürün sayısı, sipariş listesi ve sipariş durumları istekleriyle). |
| Okuma araçları | Birim testlerde Ticimax yanıt biçimiyle doğrulandı. Gerçek mağaza verisiyle doğrulama, geçerli bir yetki koduyla yapılmalıdır. |
| Yazma araçları | Birim testlerde zarf içeriği doğrulandı. **Canlı mağazada henüz denenmedi.** İlk kullanımda bir test ürünüyle deneyin. |
| Uzak mod / OAuth | Uçtan uca birim testleriyle doğrulandı (çok ve tek mağazalı akış, PKCE, şifreleme, izin tavanı). |

Testleri çalıştırmak için `npm test` (60 test). Testler gerçek bir mağazaya bağlanmaz.

## Sorun giderme

| Belirti | Neden ve çözüm |
|---|---|
| `Hatalı Kullanıcı Kodu` / `Yetki kodu hatalı` | Yetki kodu yanlış, iptal edilmiş ya da o servis için yetkisiz. Ticimax panelinde **Ayarlar → Web Servis** bölümünü kontrol edin. |
| `Mağaza adresi başka bir adrese yönlendiriyor` | Adres `www`'lu/`www`'suz ya da farklı uzantılı olmalı. Hata mesajındaki adresi kullanın. |
| `Ticimax servisi bulunamadı (HTTP 404)` | Adres bir Ticimax mağazası değil ya da web servisleri kapalı. |
| `HTTP 403` | Mağaza web servis erişimini reddetti (IP kısıtlaması olabilir). Uzak modda Vercel'in IP adresleri sabit değildir; Ticimax tarafında IP kısıtlaması varsa yerel kurulumu kullanın. |
| `özel/yerel bir ağ adresine çözülüyor` | Alan adı iç ağ IP'sine çözülüyor; güvenlik nedeniyle bağlanılmaz. |
| Ürün/sipariş listesi boş geliyor | Genel araçla çağırıyorsanız filtrede tam sayı alanlarına `-1` verin (bkz. [kurallar](#ticimax-web-servislerinin-kuralları)). |
| `… işlemine izin verilmiyor` | İşlem mevcut modda kapalı. İlgili `TICIMAX_*` ayarını açın ya da uzak modda bağlayıcıyı kaldırıp daha yüksek izin düzeyiyle yeniden bağlanın. |
| `confirm` hatası | Müşteriye etki eden ya da geri alınamaz işlem; asistan sizden açık onay almalı. |
| Yanıt kırpılıyor | Sayfa boyutunu küçültün, filtreyi daraltın ya da `TICIMAX_MAX_RESPONSE_CHARS` değerini artırın. |
| Vercel'de `503` | Ortam değişkenleri eksik/hatalı. Ayrıntı Vercel → Logs'tadır. |
| Satış özeti uyarı veriyor | Sipariş sayısı `maxSiparis` sınırına ulaştı; aralığı daraltın ya da değeri artırın. |

Ayrıntılı log için `TICIMAX_LOG_LEVEL=debug` ayarlayın; loglar stderr'e yazılır ve sırlar gizlenir.

## Geliştirme ve katkı

```bash
npm ci
npm run typecheck
npm test
npm run build
npm run setup:hooks   # commit öncesi gizli bilgi taraması
```

### Proje yapısı

| Yol | İçerik |
|---|---|
| `src/index.ts` | stdio giriş noktası |
| `src/http-handler.ts`, `src/oauth.ts` | Uzak mod ve OAuth 2.1 |
| `src/config.ts`, `src/store-url.ts` | Yapılandırma, mağaza adresi doğrulama ve SSRF koruması |
| `src/catalog.ts` | Operasyon kataloğu |
| `src/soap.ts` | SOAP zarfı üretimi, yanıt çözümleme, HTTP istemcisi |
| `src/risk.ts`, `src/policy.ts` | Risk sınıfları ve güvenlik politikası |
| `src/privacy.ts`, `src/redact.ts` | Kişisel veri maskeleme, sır gizleme |
| `src/tools/` | Genel araçlar (`meta.ts`) ve iş akışı araçları (`workflows.ts`) |
| `wsdl/` | Ticimax WSDL/XSD dosyaları (kaynak) |
| `catalog/ticimax-catalog.json` | WSDL'den üretilen katalog |
| `api/` | Vercel fonksiyonları |

### WSDL'i güncellemek

Ticimax servislerine yeni operasyon eklediğinde:

```bash
npm run wsdl:fetch      # varsayılan: https://demo.ticimax.com
npm run catalog
npm test
```

Yeni operasyonlar adlarına göre otomatik risk sınıfı alır (`Select/Get` → okuma, `Delete/Remove` → silme, diğerleri → yazma). Müşteriye etki eden ya da hassas olanları [`src/risk.ts`](src/risk.ts) listelerine ekleyin.

Katkılar için issue açın ya da pull request gönderin. Güvenlik açıkları için [SECURITY.md](SECURITY.md).

## Hakkında

**ticimax-mcp**, [Switas Consultancy](https://switas.com) tarafından geliştirilmekte ve sürdürülmektedir. Switas'ın diğer resmi olmayan MCP sunucuları arasında [aposkal-mcp](https://github.com/switaslabs/aposkal-mcp) bulunur.

**İlgili:** Ticimax mağazanızın ürün, stok ve fiyat verilerini Google, Meta, Trendyol ve diğer satış kanallarına feed olarak göndermek için [Ticimax Feedance entegrasyonu](https://www.feedance.com/tr/platform/ticimax).

- Lisans: [MIT](LICENSE)
- Ticimax ile ilişki: Yok. Bu proje Ticimax'ın resmi ürünü değildir ve Ticimax tarafından onaylanmamıştır.
- Değişiklikler: [CHANGELOG.md](CHANGELOG.md)

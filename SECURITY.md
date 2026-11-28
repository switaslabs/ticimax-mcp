# Güvenlik Politikası

**ticimax-mcp**, [Switas Consultancy](https://switas.com) tarafından geliştirilmekte ve sürdürülmektedir. Ticimax için **resmi olmayan** bir MCP sunucusudur.

## Güvenlik açığı bildirimi

Lütfen güvenlik açıklarını **herkese açık issue olarak bildirmeyin**. Bunun yerine GitHub'daki
[gizli güvenlik açığı bildirimi](https://github.com/switaslabs/ticimax-mcp/security/advisories/new)
özelliğini kullanın.

Bildiriminize sorunu yeniden üretme adımlarını ve olası etkisini ekleyin. Bildirimleri en kısa sürede yanıtlamayı hedefliyoruz.

Ticimax altyapısının kendisinde bulunan açıkları doğrudan Ticimax'a bildirin.

## Desteklenen sürümler

Yalnızca en son yayımlanan sürüm güvenlik güncellemesi alır.

## Kullanıcılar için öneriler

- **Ayrı yetki kodu kullanın.** Bu sunucu için Ticimax panelinde ayrı bir web servis yetki kodu oluşturun; ERP veya pazaryeri entegrasyonlarının kodunu paylaşmayın. Panel izin veriyorsa yalnızca gereken servisleri açın.
- **Kodu koruyun.** Yetki kodunu asla bir repoya, issue'ya, sohbete veya ekran görüntüsüne koymayın. Sızdığından şüphelendiğiniz kodu Ticimax panelinde hemen iptal edin; bu, uzak moddaki tüm bağlantıları da keser.
- **Varsayılanları koruyun.** `TICIMAX_MODE=readonly` ayarını gerekmedikçe değiştirmeyin. `TICIMAX_ALLOW_EXTERNAL` ve `TICIMAX_ALLOW_SENSITIVE` seçeneklerini yalnızca gerektiğinde açın.
- **Önizlemeleri okuyun.** Stok ve fiyat güncellemelerinde asistanın gösterdiği önizleme tablosunu kontrol etmeden onay vermeyin.
- **Onay isteklerini okuyun.** Asistan sipariş durumu, kargo, iade gibi müşteriye etki eden bir işlem için onay istediğinde ayrıntıları okuyun. `confirm: true` yalnızca sizin açık onayınızdan sonra gönderilmelidir.
- **Kişisel verileri maskeli tutun.** `TICIMAX_MASK_PERSONAL_DATA=true` varsayılanını koruyun; kapatmanız gerekiyorsa KVKK yükümlülüklerinizi gözden geçirin.
- **Üçüncü taraf içeriğe dikkat edin.** Ürün açıklamaları, sipariş notları ve müşteri yorumları modeli yönlendirmeye çalışan metinler (prompt injection) içerebilir. Riskli işlemlerin varsayılan olarak kapalı olmasının bir nedeni de budur.
- **Uzak kurulumu koruyun.** `MCP_SECRET_KEY` ve `MCP_AUTH_TOKEN` değerlerini parola gibi saklayın. Herkese açık çok mağazalı kurulumlarda Vercel Firewall ile hız sınırı ekleyin; gerekirse `MCP_ACCESS_PASSWORD` ile erişimi sınırlayın.

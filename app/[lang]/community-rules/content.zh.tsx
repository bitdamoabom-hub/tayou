import Link from 'next/link';
import { DAILY_COMMENTS, DAILY_POSTS } from '@/lib/community.ts';

export const title = '附近使用规则 · tayou';

export default function Rules() {
  return (
    <div className="page">
      <Link href="/town" className="link-btn" style={{ display: 'inline-block', marginLeft: -10 }}>‹ 附近</Link>
      <h1>附近使用规则</h1>
      <p className="muted">本译文与韩文版本不一致时，以韩文版本为准。</p>
      <p>&ldquo;附近&rdquo;是途经同一车站的人们分享路上消息的地方。为了让大家都能舒心使用，请遵守以下规则。</p>

      <h2>1. 禁止发布的内容</h2>
      <ul>
        <li>辱骂、仇恨·歧视言论，骚扰或威胁他人的内容</li>
        <li>电话号码、银行账号、链接、广告·推广、重复发布相同内容</li>
        <li>他人的面孔·姓名·车牌号等可识别信息（照片也一样，请拍摄时避免露出面孔和车牌）</li>
        <li>偷拍的照片、非法拍摄物</li>
        <li>虚假报料（没有经过的满员车、不存在的施工等）</li>
        <li>违法行为、淫秽内容及其他法律禁止的内容</li>
      </ul>

      <h2>2. 发布数量</h2>
      <p>帖子每天最多{DAILY_POSTS}条（注册当天最多1条），评论每天最多{DAILY_COMMENTS}条。每条帖子最多可上传2张照片。</p>
      <p>在地图报料（违章停车·危险障碍物·流浪动物·拾得物·车站问题）中选择的位置会与帖子一起<b>公开给所有人查看</b>。不会保存你的当前位置。
        照片被举报并隐藏时，照片也会立即撤下。</p>

      <h2>3. 举报与临时措施</h2>
      <ul>
        <li>每条帖子·评论·报料都可以点<b>举报</b>。</li>
        <li>3位不同的用户举报后，即使运营者尚未查看，也会<b>立即隐藏</b>（临时措施）。</li>
        <li>运营者确认后，违反规则的会删除，否则恢复显示。</li>
        <li>多次违反规则的，可能会被暂停发布帖子·评论·报料。</li>
        <li>对不想看到的人点<b>屏蔽</b>后，你将看不到对方的帖子和评论。可以在&ldquo;我的&rdquo;中解除。</li>
      </ul>

      <h2>4. 管理我的帖子</h2>
      <p>你发布的帖子和评论可以随时删除（<Link href="/town/mine">我的帖子·评论</Link>）。删除账号时会全部一并删除。</p>

      <h2>5. 权利侵害举报·咨询</h2>
      <p>如果你的权利受到诽谤或隐私侵犯等侵害，请点该帖子的<b>举报</b>，或通过 Play 商店 App 信息中的开发者联系方式，附上帖子地址告知我们。确认期间该帖子将被隐藏。</p>
      <p className="muted">生效日期：2026年11月19日 · <Link href="/privacy">隐私政策</Link></p>
    </div>
  );
}

import React from 'react';
import {Platform, StyleSheet, Text, useWindowDimensions, View, type LayoutChangeEvent, type StyleProp, type ViewStyle} from 'react-native';
import {LinearGradient} from 'expo-linear-gradient';
import {MoveLabel} from './MoveLabel';
import {boardArt} from './boardArt';
import {faceScale, fitName, headerSize, printedTags, type ActionStatus} from './cardGuide';
import type {Icon, Info, Production, Req, Vp} from './cards';
import {c, display, faceLayout as face, kinds, layout, plate, size, smallCard, type CardSize} from './design';
import type {Card} from './game';
import {BoardIcon, BoardImage} from './GameIcon';

export function Coin({amount, width, reduced}: {reduced?: boolean; amount: number | string; width: number}) {
  const digits = String(amount).length;
  const fontSize = Math.round(width * (digits > 2 ? 0.4 : digits === 2 ? 0.55 : 0.62));
  return (
    <View style={s.center}>
      <BoardIcon name="megacredits" size={width} />
      {reduced && [[-1, 0], [1, 0], [0, -1], [0, 1]].map(([x, y], i) =>
        <Text key={i} accessible={false} allowFontScaling={false}
          style={[s.print, {position: 'absolute', fontSize, transform: [{translateX:x}, {translateY:y}]}]}>{amount}</Text>)}
      <Text allowFontScaling={false} style={[s.print, {position: 'absolute', fontSize}, reduced && {color:c.discount}]}>{amount}</Text>
    </View>
  );
}

export function ProductionPlate({style, children}: {style: StyleProp<ViewStyle>; children: React.ReactNode}) {
  return (
    <View style={style}>
      {/* This layer covers the padding too. On iOS a percentage size on the image alone would not. */}
      <View style={StyleSheet.absoluteFill}>
        <BoardImage accessible={false} source={boardArt['production box']} resizeMode="cover" style={{width: '100%', height: '100%'}} />
      </View>
      {children}
    </View>
  );
}

export function ProductionIcon({name, size}: {name: string; size: number}) {
  return <ProductionPlate style={{padding: 3, borderRadius: face.radius, overflow: 'hidden'}}>
    <BoardIcon name={name} size={size} />
  </ProductionPlate>;
}

function NoTags({width}: {width: number}) {
  return (
    <View style={[s.center, s.empty, {width, height: width, borderRadius: width / 2}]}>
      <View style={s.cross} />
      <View style={[s.cross, {transform: [{rotate: '45deg'}]}]} />
    </View>
  );
}

function Badge({tag, size}: {tag: string; size: number}) {
  return (
    <View style={[s.badge, {right: -size / 2}]}>
      {tag === 'no_tags' ? <NoTags width={size} />
        : tag === 'req' ? <View style={s.badgePlate} />
        : <BoardIcon name={'badge:' + tag} size={size} />}
    </View>
  );
}

function SymbolMark({value, width, inBox}: {value: string; width: number; inBox?: boolean}) {
  const color = inBox ? c.white : c.ink;
  if (!Object.hasOwn(boardArt, value)) {
    return <Text allowFontScaling={false} style={[display, {color, fontSize: size.small}]}>{value}</Text>;
  }
  return <BoardImage accessible={false} source={boardArt[value]} resizeMode="contain"
    style={{width: width * (value === '->' ? 0.9 : 0.45), height: width * (value === ':' ? 0.5 : 1),
      tintColor: value === '->' ? undefined : color}} />;
}

function ProductionBox({box, width}: {box: Production; width: number}) {
  return (
    <View style={s.pieces}>
      <ProductionPlate style={s.production}>
        {box.m.map((row, i) => <Pieces key={'loss' + i} icons={row} sign={i ? undefined : '-'} width={width} inBox />)}
        {box.p.map((row, i) => <Pieces key={i} icons={row} sign={i || !box.m.length ? undefined : '+'} width={width} inBox />)}
      </ProductionPlate>
      {box.star && <SymbolMark value="*" width={width} />}
    </View>
  );
}

function Piece({icon, width, inBox}: {icon: Icon; width: number; inBox?: boolean}) {
  if ('box' in icon) return <ProductionBox box={icon.box} width={width} />;
  if ('s' in icon) return <SymbolMark value={icon.s} width={width} inBox={inBox} />;
  if ('t' in icon) return <Text allowFontScaling={false} style={s.plate}>{icon.t}</Text>;
  const {i, n = 1, tag, x, no} = icon;
  const coin = i === 'megacredits';
  const greenery = i === 'greenery' && tag === 'oxygen';
  const badge = !greenery && tag;
  const count = !coin && n >= 2 && n <= 3 ? n : 1;
  const dimension = i === 'wild' ? Math.max(face.wild, width) : width;
  const badgeSize = Math.max(face.badge, Math.round(width * 0.55));
  const copies = (
    <View style={[s.copies, icon.any && s.any]}>
      {!coin && n !== count && <Text allowFontScaling={false} style={[s.print, {marginRight: 1, fontSize: Math.max(size.small, width / 2)}, icon.any && {marginLeft: 2}, inBox && s.light]}>{n}</Text>}
      {Array.from({length: count}, (_, index) => (
        <View key={index} style={[s.center, badge && {marginRight: badgeSize / 2}]}>
          {coin ? <Coin amount={x ?? n} width={width} />
            : i === 'no_tags' ? <NoTags width={width} />
            : <BoardIcon name={greenery ? 'greenery^oxygen' : i} size={dimension} />}
          {no && <View style={s.cross} />}
          {badge && <Badge tag={badge} size={badgeSize} />}
        </View>
      ))}
    </View>
  );
  return icon.any && inBox ? <View style={s.contrast}>{copies}</View> : copies;
}

function Pieces({icons, width, inBox, sign, style}: {
  icons: Array<Icon>; width: number; inBox?: boolean; sign?: string; style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[s.pieces, inBox && s.output, style]}>
      {icons.map((icon, i) => {
        const piece = <Piece key={i} icon={icon} width={width} inBox={inBox} />;
        return sign && i === 0 ? <View key={i} style={s.pieces}>
          <SymbolMark value={sign} width={width} inBox />
          {piece}
        </View> : piece;
      })}
    </View>
  );
}

function Requirements({items, width, fontSize, onLayout}: {
  items: Array<Req>; width: number; fontSize: number; onLayout?: (event: LayoutChangeEvent) => void;
}) {
  return (
    <View onLayout={onLayout} style={[s.requirement, items.some(item => item.max) && s.maximum, items.some(item => item.any) && s.any]}>
      {items.map(({i, n, max, prod}, index) => {
        const text = i === 'temperature' ? n + '°C' : i === 'oxygen' ? n + '%' : n === 1 ? '' : String(n);
        return (
          <View key={index} style={s.copies}>
            {(max || !!text) && <Text allowFontScaling={false} style={[s.print, {fontSize}]}>{max && 'max '}{text}</Text>}
            {i === 'oxygen' ? (
              <View style={s.oxygen}>
                <Text allowFontScaling={false} style={[s.print, {fontSize}]}>O</Text>
                <Text allowFontScaling={false} style={s.lower}>2</Text>
              </View>
            ) : prod ? (
              <ProductionPlate style={s.requiredProduction}>
                <BoardIcon name={i} size={width} />
              </ProductionPlate>
            ) : i !== 'temperature' && <BoardIcon name={i} size={width} />}
          </View>
        );
      })}
    </View>
  );
}

function Header({info, cost, width, measurements, inset, reduced, onTagsLayout, newUntil, labelKey}:
  Pick<Props, 'info' | 'cost' | 'width' | 'measurements' | 'reduced' | 'onTagsLayout' | 'newUntil'> & {inset: number; labelKey?: string}) {
  const [kindWidth, setKindWidth] = React.useState(0);
  const [reqWidth, setReqWidth] = React.useState(0);
  const req = info.face?.req;
  const {coin, tag, reqIcon, between} = headerSize(info, measurements);
  const tags = printedTags(info);
  const label = info.type === 'corporation' ? 'Corp' : info.type === 'prelude' ? 'Prelude' : undefined;
  const paddingVertical = inset + face.rowGap / 2;
  const left = inset + (label ? kindWidth + between : cost !== undefined ? coin + between : 0) + (req ? reqWidth + between : 0);
  const right = inset + (tags.length ? tags.length * tag + (tags.length - 1) * face.tagGap + between : 0);
  return (
    <LinearGradient colors={plate.header} style={[s.header, {gap: between, paddingHorizontal: inset, paddingVertical,
      minHeight: coin + 2 * paddingVertical}]}>
      {label ? <Text allowFontScaling={false} style={s.kind} onLayout={newUntil ? e => setKindWidth(e.nativeEvent.layout.width) : undefined}>{label}</Text>
        : cost !== undefined && <Coin amount={cost} width={coin} reduced={reduced} />}
      {req && <Requirements items={req} width={reqIcon} fontSize={measurements.reqText}
        onLayout={newUntil ? e => setReqWidth(e.nativeEvent.layout.width) : undefined} />}

      {/* Web can move the strip without issuing a resize. Native keeps its loaded images. */}
      {!!tags.length && <View key={Platform.OS === 'web' && onTagsLayout ? width : undefined} style={s.tags} onLayout={onTagsLayout}>
        {tags.map((name, i) => <BoardIcon key={i} name={'tag-' + name} size={tag} />)}
      </View>}
      {newUntil !== undefined && (!label || kindWidth > 0) && (!req || reqWidth > 0) &&
        <MoveLabel key={labelKey} hand expiresAt={newUntil} text="New in Hand" left={left} right={right} />}
    </LinearGradient>
  );
}

function Points({vp, measurements}: {vp: Vp; measurements: CardSize}) {
  const diameter = measurements.points;
  const width = Math.max(size.small, Math.round(diameter * 0.6));
  return (
    <LinearGradient colors={plate.points} style={[s.points, {minWidth: diameter, minHeight: diameter}]}>
      <Text allowFontScaling={false} style={[display, {fontSize: width}]}>
        {typeof vp === 'number' ? vp : vp.once ? vp.points + ' if 1+' : vp.points + '/' + (vp.per === 1 ? '' : vp.per)}
      </Text>
      {typeof vp === 'object' && <Piece icon={vp.item} width={width} inBox />}
      {typeof vp === 'object' && vp.star && <SymbolMark value="*" width={width} inBox />}
    </LinearGradient>
  );
}

type Props = {
  newUntil?: number;
  resources?: Card['resources'];
  bonus?: Card['bonusResource'];
  info: Info;
  name: string;
  cost?: number;
  width: number;
  measurements: CardSize;
  form: 'full' | 'column';
  owner?: string;
  effect?: string;
  reduced?: boolean;
  actionStatus?: ActionStatus;
  onTagsLayout?: (event: LayoutChangeEvent) => void;
};

// A full board holds up to 60 of these, and any change on the Turn tab reaches them.
export const CardFace = React.memo(function CardFace({newUntil, resources, bonus, info, name, cost, reduced, width, measurements, form, owner, effect, actionStatus, onTagsLayout}: Props) {
  const {fontScale} = useWindowDimensions();
  const scale = faceScale(fontScale);
  const {pad, icon} = measurements;
  const inset = Math.max(5, pad - face.edge);
  const fit = fitName(info.w, (width - 2 * (inset + face.edge)) / scale, measurements.name, name);
  const fontSize = fit.size * scale;
  const {fx, prod, out, vp} = info.face ?? {};
  const labelKey = newUntil ? [newUntil, width, fontScale].join('/') : undefined;
  const measureHeader = info.face?.req || info.type === 'prelude' || info.type === 'corporation';
  const bottom = prod || out?.length || resources || bonus?.length || actionStatus || vp !== undefined;
  return (
    <View testID="card.face" aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Header key={measureHeader ? labelKey : undefined} width={width} newUntil={newUntil} labelKey={labelKey}
        reduced={reduced} info={info} cost={cost} measurements={measurements} inset={inset} onTagsLayout={onTagsLayout} />
      <LinearGradient colors={kinds[info.type] ?? kinds.standard} start={{x: 0, y: 0}} end={{x: 1, y: 0}}
        style={{paddingHorizontal: inset, paddingVertical: form === 'column' ? face.rowGap : face.bandPad}}>
        <Text allowFontScaling={false} style={[s.print, {fontSize, lineHeight: Math.ceil(face.lineRatio * fontSize)}]}>
          {fit.text}
        </Text>
      </LinearGradient>
      {!!owner && <Text allowFontScaling={false} style={[s.owner, {paddingHorizontal: inset}]}>{owner}</Text>}
      {!!fx?.length && <View style={[s.effects, {paddingHorizontal: inset}]}>
        {fx.map(({c, d, r, or}, i) => (
          <Pieces key={i} width={icon} style={s.effect} icons={[...c, {s: d}, ...r, ...(or ? [{s: 'OR'}] : [])]} />
        ))}
      </View>}
      {!!bottom && <View style={[s.bottom, {paddingHorizontal: inset, paddingVertical: pad / 2}]}>
        {prod && <ProductionBox box={prod} width={icon} />}
        {out && <View style={s.outputs}>
          {out.map((row, i) => <Pieces key={i} icons={row} width={icon} style={s.output} />)}
        </View>}
        {!!resources && <View style={s.stored}>
          <Text allowFontScaling={false} style={[display, {fontSize: size.small}]}>{resources}</Text>
          <BoardIcon name={'res-' + (info.resourceType?.toLowerCase() ?? 'resource')} size={size.body} />
        </View>}
        {!!bonus?.length && <ProductionBox width={icon}
          box={{m: [], p: [bonus.map(i => ({i}))]}} />}
        {actionStatus && <Text allowFontScaling={false}
          style={[s.status, actionStatus === 'Action ready' && {backgroundColor: c.ready}]}>
          {actionStatus === 'Action ready' ? '✓' : 'Used'}
        </Text>}
        {vp !== undefined && <Points vp={vp} measurements={measurements} />}
      </View>}
      {!!effect && <Text allowFontScaling={false} testID="card-effect" style={[s.caption, {
        fontSize: size.caption * scale, lineHeight: Math.ceil(face.captionLine * scale), paddingHorizontal: inset,
      }]}>{effect}</Text>}
    </View>
  );
});

const row = {flexDirection: 'row', alignItems: 'center'} as const;
const print = {...display, color: c.ink, fontSize: size.small, textAlign: 'center'} as const;
const s = StyleSheet.create({
  print,
  light: {color: c.white},
  center: {justifyContent: 'center', alignItems: 'center'},
  header: {...row, flexWrap: 'wrap', alignContent: 'center'},
  kind: {...print, color: c.cardText, fontSize: size.fine, textTransform: 'uppercase'},
  tags: {...row, marginLeft: 'auto', gap: face.tagGap},
  requirement: {...row, paddingHorizontal: 1, borderWidth: 1, borderColor: c.requirementEdge,
    borderRadius: face.radius, gap: face.pieceGap, backgroundColor: c.minimum},
  maximum: {backgroundColor: c.maximum},
  oxygen: {...row, paddingBottom: 2},
  lower: {...print, fontSize: size.fine, top: 3},
  requiredProduction: {padding: 2, borderRadius: face.radius, overflow: 'hidden'},
  owner: {...print, paddingVertical: 2},
  effects: {backgroundColor: c.effect, gap: face.rowGap, paddingTop: face.rowGap / 2, paddingBottom: face.rowGap / 2 - 1,
    borderBottomColor: c.cardLine, borderBottomWidth: 1},

  pieces: {...row, gap: face.pieceGap, maxWidth: '100%'},
  effect: {flexWrap: 'wrap', justifyContent: 'center'},
  output: {flexWrap: 'wrap'},
  copies: {...row, gap: face.tagGap},
  any: {borderColor: c.anyPlayer, borderWidth: face.edge, borderRadius: layout.small},
  contrast: {borderRadius: layout.small, borderWidth: 1, borderColor: c.white},
  empty: {backgroundColor: c.white, borderWidth: 1, borderColor: c.ink},
  cross: {position: 'absolute', width: '100%', height: face.edge, backgroundColor: c.anyPlayer, transform: [{rotate: '-45deg'}]},
  badge: {position: 'absolute', top: 0},
  badgePlate: {width: face.badge, height: size.caption, backgroundColor: c.minimum, borderWidth: 1,
    borderColor: c.requirementEdge, borderRadius: face.radius},
  plate: {...print, padding: 2, backgroundColor: c.minimum, borderRadius: face.radius,
    fontSize: size.fine, maxWidth: '100%', overflow: 'hidden'},
  bottom: {...row, flexWrap: 'wrap', gap: face.rowGap},
  production: {padding: 2, backgroundColor: c.production, borderColor: c.pointsEdge, borderRadius: face.radius,
    borderWidth: 1, gap: face.pieceGap, flexShrink: 1},
  // Without a limit here iOS starts this at no width, never moves it to its own line, and cuts off the last icon.
  outputs: {flexGrow: 1, maxWidth: '100%', gap: face.pieceGap},
  points: {...row, marginLeft: 'auto', justifyContent: 'center', borderWidth: 1, paddingHorizontal: 3,
    borderColor: c.pointsEdge, borderRadius: layout.radius * 2, gap: 1},
  stored: {...row, gap: 2, paddingHorizontal: 4, minHeight: smallCard.icon, borderRadius: layout.small, backgroundColor: c.panel},
  status: {...display, fontSize: size.caption, padding: 2, backgroundColor: c.panel, borderRadius: face.radius, overflow: 'hidden'},
  caption: {color: c.cardText, paddingTop: 2, paddingBottom: face.rowGap},
});

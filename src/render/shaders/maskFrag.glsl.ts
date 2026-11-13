// ⚠️ 此文件由 scripts/buildShaders.js 自动生成，请勿手动编辑
// 源文件：maskFrag.glsl
// 如需修改 shader，请编辑 maskFrag.glsl 然后运行 npm run shaders
export const MASK_FRAG_SRC = `
// 主光照遮罩 fragment shader
// 在一个 draw call 中完成：手电筒光锥遮罩 + 自身发光 + 环境感知 + 漫散射 + VPL
precision highp float;
varying vec2 v_uv;

// 屏幕与相机
uniform vec2 u_resolution;
uniform vec2 u_playerPos;   // 手电镜头位置
uniform vec2 u_bodyPos;     // 近身可读性仍以角色躯干为中心
uniform vec2 u_cameraPos;   // 相机位置（屏幕中心对应的世界坐标）
uniform float u_zoom;
uniform vec2 u_shake;

// 手电筒参数
uniform float u_angle;
uniform float u_fov;
uniform float u_maxDist;
uniform float u_flashlightActive;
uniform float u_karstMode;
uniform vec3 u_extinction;
uniform float u_karstScatter;
uniform float u_volumeMode;
uniform vec4 u_volumeBounce[10];
uniform vec4 u_volumeBounceNormals[10];
uniform sampler2D u_karstBounceTex;
uniform float u_karstBounceCount;
uniform vec4 u_karstBouncePositions[6];
uniform vec4 u_karstBounceDirections[6];
uniform vec4 u_karstBounceColors[6];


// 中心光束
uniform float u_centerFov;

// 自身发光
uniform float u_selfGlowRadius;
uniform float u_selfGlowIntensity;

// 环境感知
uniform float u_ambientRadius;
uniform float u_ambientIntensity;

// 遮罩基础
uniform float u_maskAlpha;
uniform float u_worldSurfaceY;

// 手电筒参数化
uniform float u_flatRatio;        // 径向全亮区占比
uniform float u_edgeFadeRatio;    // 角度边缘淡出区占比
uniform float u_maskPow;          // 遮罩 alpha 的 pow 指数
uniform float u_maskMinAlpha;     // 最亮处最小遮罩 alpha

// VPL 参数化
uniform float u_vplRadius;        // VPL 影响半径
uniform float u_vplMaskStrength;  // VPL 在遮罩层的亮度系数

// 后处理参数
uniform float u_exposure;             // 曝光值（手动或自动）
uniform float u_enableToneMapping;    // 是否启用 tone mapping
uniform float u_toneMappingMode;      // 0=Reinhard, 1=ACES
uniform float u_reinhardWhitePoint;   // Reinhard 扩展白点

// 漫散射参数化
uniform float u_scatterIntensity;    // 漫散射强度
uniform float u_scatterDistRatio;    // 漫散射中心距离占 maxDist 比例
uniform float u_scatterRadiusRatio;  // 漫散射半径占 maxDist 比例

// 光锥多边形纹理
uniform sampler2D u_polyTex;
uniform float u_polyCount;



// VPL 纹理
uniform sampler2D u_vplTex;
uniform float u_vplCount;

// NPC 光源
uniform vec2 u_npcPos;
uniform float u_npcAngle;
uniform float u_npcDist;
uniform float u_npcActive;

// 纹理尺寸常量（与 WebGLLight.ts 中 POLY_TEX_WIDTH 保持一致）
const float POLY_TEX_SIZE = 512.0;

// 稳健的角度差计算
float angleDiff(float a, float b) {
    float d = a - b;
    d = d - floor(d / 6.2831853 + 0.5) * 6.2831853;
    return abs(d);
}

// 将屏幕UV转换为世界坐标
vec2 screenToWorld(vec2 uv) {
    vec2 screenPos = vec2(uv.x, 1.0 - uv.y) * u_resolution;
    vec2 centered = screenPos - u_resolution * 0.5 - u_shake;
    return centered / u_zoom + u_cameraPos;
}

// 平滑步进函数
float smoothFade(float t) {
    t = clamp(t, 0.0, 1.0);
    return t * t * (3.0 - 2.0 * t);
}

// 从光锥多边形纹理查询某角度的遮挡距离
float queryOcclusionDist(float fragAngle, float lightAngle, float fov) {
    float halfFov = fov * 0.5;
    float da = fragAngle - lightAngle;
    da = da - floor(da / 6.2831853 + 0.5) * 6.2831853;
    float t = (da + halfFov) / fov;
    if (t < 0.0 || t > 1.0) return 0.0;
    float index=clamp(t,0.0,1.0)*max(0.0,u_polyCount-1.0);
    float i=floor(index);
    vec4 a=texture2D(u_polyTex,vec2((i+0.5)/POLY_TEX_SIZE,0.25));
    vec4 b=texture2D(u_polyTex,vec2((min(u_polyCount-1.0,i+1.0)+0.5)/POLY_TEX_SIZE,0.25));
    return mix(a.r,b.r,fract(index))*u_maxDist;
}



// 计算手电筒光源的亮度贡献
// 均匀铺光模型：中间一大段全亮，到边缘迅速但平滑地变暗
float computeFlashlight(vec2 worldPos, vec2 lightPos, float lightAngle, float maxDist, float fov, float centerFov, bool isPrimary) {
    vec2 toFrag = worldPos - lightPos;
    float dist = length(toFrag);
    if (dist > maxDist * 1.15) return 0.0;
    
    float fragAngle = atan(toFrag.y, toFrag.x);
    float halfFov = fov * 0.5;
    float da = angleDiff(fragAngle, lightAngle);
    
    if (da > halfFov + 0.1) return 0.0;
    
    // 角度淡出：从 FOV 的 (1 - edgeFadeRatio) 处开始渐变到边缘
    float fadeStartAngle = halfFov * (1.0 - u_edgeFadeRatio);
    float angularFade = da < fadeStartAngle ? 1.0 : 
        1.0 - smoothFade((da - fadeStartAngle) / (halfFov * u_edgeFadeRatio + 0.001));
    
    // 遮挡查询
    float occDist = queryOcclusionDist(fragAngle, lightAngle, fov);
    float featherDist = maxDist * 0.25;
    if (dist > occDist + featherDist) return 0.0;
    
    // Continuous blocker fade, without a 1.0 to 0.5 brightness jump.
    float occFade=1.0-smoothstep(occDist-1.0,occDist+featherDist,dist);

    // 径向衰减：前 flatRatio 全亮，之后平滑衰减到 0
    float dr = dist / maxDist;
    float radialFade;
    if (dr < u_flatRatio) {
        radialFade = 1.0;
    } else {
        float t = (dr - u_flatRatio) / (1.0 - u_flatRatio + 0.001);
        radialFade = 1.0 - smoothFade(t);
    }
    
    float brightness = angularFade * radialFade * occFade;
    
    return clamp(brightness, 0.0, 1.0);
}

vec3 karstReflectedWater(vec2 p) {
    vec3 reflected=vec3(0.0);
    for(int i=0;i<6;i++){
        if(float(i)>=u_karstBounceCount)break;
        vec4 source=u_karstBouncePositions[i],dir=u_karstBounceDirections[i];
        vec2 delta=p-source.xy;float d=length(delta),radius=dir.z;if(d>radius)continue;
        float a=(atan(delta.y,delta.x)/6.2831853+0.5)*64.0,index=floor(a);
        vec2 v0=texture2D(u_karstBounceTex,vec2((index+0.5)/64.0,(float(i)+0.5)/6.0)).rg;
        vec2 v1=texture2D(u_karstBounceTex,vec2((mod(index+1.0,64.0)+0.5)/64.0,(float(i)+0.5)/6.0)).rg;
        float limit=mix(v0.r*65280.0+v0.g*255.0,v1.r*65280.0+v1.g*255.0,fract(a))/65535.0*radius;
        float visibility=1.0-smoothstep(limit-1.0,limit+4.0,d);
        float hemi=0.18+0.82*max(0.0,dot(delta/max(d,0.01),dir.xy));
        float spread=pow(1.0-smoothstep(0.0,radius,d),2.0)/(1.0+pow(d/88.0,2.0));
        reflected+=u_karstBounceColors[i].rgb*source.w*hemi*spread*visibility;
    }
    return reflected*u_flashlightActive;
}

// 前景沿用二维绘制，但受同一组三维岩面落点的回光影响。
// 没有岩面命中就没有回光；尚未在这一层做三维二次遮挡。
float volumeReflectedLight(vec2 p) {
    float light = 0.0;
    for (int i = 0; i < 10; i++) {
        vec4 source = u_volumeBounce[i], normal = u_volumeBounceNormals[i];
        if (source.w <= 0.0) continue;
        vec3 delta = vec3(p, 0.0) - source.xyz;
        float d = length(delta);
        float hemi = max(0.0, dot(normal.xyz, delta / max(d, 0.01)));
        light += source.w * hemi / (1.0 + d*d / 65000.0) * (1.0 - smoothstep(220.0, normal.w, d));
    }
    // 洞壁按线性能量着色后转到显示亮度；前景暗罩也使用同样的响应，避免身体只剩黑影。
    float irradiance = light * 0.23;
    return pow(irradiance / (1.0 + irradiance), 1.0 / 2.2) * u_flashlightActive;
}

void main() {
    vec2 worldPos = screenToWorld(v_uv);
    
    float darkness = u_maskAlpha;
    if (u_worldSurfaceY >= 0.0) { float depth = clamp((worldPos.y-u_worldSurfaceY)/1100.0,0.0,1.0); darkness = mix(0.03,0.995,pow(depth,1.48)); }
    float totalLight = 0.0;
    if (u_karstMode > 0.5) {
        vec2 delta = worldPos - u_playerPos;
        float dist = length(delta), theta = atan(delta.y, delta.x) - u_angle;
        theta = atan(sin(theta), cos(theta));
        float spill = exp(-pow(abs(theta) / max(0.01, u_fov * 0.36), 4.0));
        spill *= 1.0 - smoothstep(u_fov * 0.43, u_fov * 0.5, abs(theta));
        float hot = exp(-theta * theta / 0.031);
        float occ = queryOcclusionDist(atan(delta.y, delta.x), u_angle, u_fov);
        float visible = 1.0 - smoothstep(occ - 1.0, occ + 8.0, dist);
        float fall = (1.0 - smoothstep(u_maxDist * 0.72, u_maxDist, dist)) / (1.0 + pow(dist / 188.0, 2.0));
        vec3 transmission = exp(-u_extinction * (dist * 1.48 + 34.0));
        float luminance = dot(transmission, vec3(0.2126, 0.7152, 0.0722));
        float incident = (spill * 0.65 + hot * 0.55) * visible * fall * luminance * u_flashlightActive;
        float bodyDist = length(worldPos - u_bodyPos);
        float self = (1.0 - smoothstep(12.0, 90.0, bodyDist)) * 0.42;
        float indirect = exp(-dist / 170.0) * 0.065 * u_flashlightActive * u_karstScatter;
        if (u_volumeMode > 0.5) {
            // 角色近身保留全向可读性，关灯也能辨认身体；90单位外归零，不铺成全室光晕。
            self = (1.0 - smoothstep(30.0, 90.0, bodyDist)) * 0.60;
            indirect = volumeReflectedLight(worldPos);
        }
        vec3 bounce=u_karstMode>1.5?karstReflectedWater(worldPos):vec3(0.0);
        float light = clamp(incident * 1.45 + self + indirect + dot(bounce,vec3(0.2126,0.7152,0.0722))*1.9, 0.0, 0.92);
        vec3 dark = vec3(0.001, 0.003, 0.005);
        gl_FragColor = vec4(dark, darkness * (1.0 - light));
        return;
    }
    // 主手电筒
    if (u_flashlightActive > 0.5) {
        totalLight += computeFlashlight(worldPos, u_playerPos, u_angle, u_maxDist, u_fov, u_centerFov, true);
    }
    
    // NPC 手电筒
    if (u_npcActive > 0.5) {
        totalLight += computeFlashlight(worldPos, u_npcPos, u_npcAngle, u_npcDist, u_fov, u_centerFov, false) * 0.8;
    }
    
    // 自身发光
    float selfDist = length(worldPos - u_bodyPos);
    if (selfDist < u_selfGlowRadius) {
        float selfT = selfDist / u_selfGlowRadius;
        float selfGlow = u_selfGlowIntensity * (1.0 - smoothFade(selfT));
        totalLight += selfGlow;
    }
    
    // 环境感知
    if (selfDist < u_ambientRadius) {
        float ambT = selfDist / u_ambientRadius;
        float ambGlow = u_ambientIntensity * (1.0 - smoothFade(ambT));
        totalLight += ambGlow;
    }
    
    // NPC 自身发光
    if (u_npcActive > 0.5) {
        float npcDist = length(worldPos - u_npcPos);
        float npcGlowR = u_selfGlowRadius * 0.7;
        if (npcDist < npcGlowR) {
            float npcT = npcDist / npcGlowR;
            float npcGlow = u_selfGlowIntensity * 0.6 * (1.0 - smoothFade(npcT));
            totalLight += npcGlow;
        }
    }
    
    // 漫散射
    if (u_flashlightActive > 0.5) {
        float scatterDist = u_maxDist * u_scatterDistRatio;
        vec2 scatterPos = u_playerPos + vec2(cos(u_angle), sin(u_angle)) * scatterDist;
        float scatterR = u_maxDist * u_scatterRadiusRatio;
        float sDist = length(worldPos - scatterPos);
        if (sDist < scatterR) {
            float scatterT = sDist / scatterR;
            totalLight += u_scatterIntensity * (1.0 - smoothFade(scatterT));
        }
    }
    
    // VPL 反弹光
    for (int i = 0; i < 128; i++) {
        if (float(i) >= u_vplCount) break;
        float texU = (float(i) + 0.5) / 128.0;
        vec4 vplData = texture2D(u_vplTex, vec2(texU, 0.5));
        vec2 vplPos = vplData.xy;
        float vplAlpha = vplData.a;
        if (vplAlpha < 0.01) continue;
        float vplDist = length(worldPos - vplPos);
        if (vplDist < u_vplRadius) {
            float vplT = vplDist / u_vplRadius;
            // 用 smoothFade 让衰减曲线更平滑，边缘不突兀
            float vplFade = vplAlpha * u_vplMaskStrength * (1.0 - smoothFade(vplT));
            totalLight += vplFade;
        }
    }
    
    // 曝光
    totalLight *= u_exposure;

    // Tone Mapping
    if (u_enableToneMapping > 0.5) {
        if (u_toneMappingMode < 0.5) {
            // Reinhard 扩展
            float wp2 = u_reinhardWhitePoint * u_reinhardWhitePoint;
            totalLight = totalLight * (1.0 + totalLight / wp2) / (1.0 + totalLight);
        } else {
            // ACES Filmic
            float a = 2.51;
            float b = 0.03;
            float c = 2.43;
            float d = 0.59;
            float e = 0.14;
            totalLight = clamp((totalLight * (a * totalLight + b)) / (totalLight * (c * totalLight + d) + e), 0.0, 1.0);
        }
    }

    // 最终遮罩
    float lightClamped = clamp(totalLight, 0.0, 1.0);
    
    // 深蓝色基底（被照亮的水的颜色）
    vec3 darkWaterColor = vec3(0.008, 0.016, 0.039);
    // 被照亮区域的深蓝色调
    vec3 litWaterColor = vec3(0.02, 0.04, 0.12);
    
    // 光照越强，颜色越偏向深蓝（而非完全透明）
    vec3 finalColor = mix(darkWaterColor, litWaterColor, lightClamped);
    
    // alpha：光照区域大幅降低遮罩不透明度
    float lightPow = pow(lightClamped, u_maskPow);
    float finalAlpha = darkness * mix(1.0, u_maskMinAlpha, lightPow);
    
    // 非预乘 alpha 输出：遮罩层在所有平台都已验证工作，保持不变
    gl_FragColor = vec4(finalColor, finalAlpha);
}
`;

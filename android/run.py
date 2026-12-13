"""Boot a disposable API 35 device and run the bundled local page in Android System WebView."""
from pathlib import Path
import zipfile,secrets,datetime,hashlib
import os,sys,subprocess as sp,socket,time,tempfile,shutil,json
ROOT = Path(__file__).resolve().parent
sdk = Path(os.environ.get("ANDROID_HOME", Path.home()/"Library/Android/sdk")).resolve()
JDK=Path(sp.check_output(['/usr/libexec/java_home','-v','17'],text=True).strip())/'bin'
EMULATOR=sdk/'emulator/emulator'
ADB=sdk/'platform-tools/adb'
BUILD=sdk/'build-tools/35.0.0'
ANDROID=sdk/'platforms/android-35/android.jar'
IMAGE='system-images/android-35/google_apis/arm64-v8a/'
if not ((sdk/IMAGE/'system.img').is_file() and ANDROID.is_file() and BUILD.is_dir() and EMULATOR.is_file() and ADB.is_file()):
    raise RuntimeError('ไม่พบ Android SDK หรืออิมเมจ API 35 ที่กำหนด โปรดดู README.md')


def ports():
    for port in range(5668,5600,-2):
        with socket.socket() as console, socket.socket() as transport, socket.socket() as server:
            try:
                console.bind(('127.0.0.1',port))
                transport.bind(('127.0.0.1',port+1))
                server.bind(('127.0.0.1',0))
                return port,server.getsockname()[1]
            except OSError:
                continue
    raise RuntimeError('No free ports')

def run(args, check=True, timeout=70):
    return sp.run(args,cwd=work,check=check,timeout=timeout,stdout=sp.PIPE,stderr=sp.STDOUT,text=True).stdout.strip()

def adb(*args,**kw):
    if own_server.poll() is not None: raise RuntimeError('Private ADB server stopped')
    return run([ADB,'-P',str(server),'-s',f'emulator-{port}',*args],**kw)

def prepare():
    avd=work/'avd'
    instance=avd/(name+'.avd')
    instance.mkdir(parents=True)
    (avd/(name+'.ini')).write_text(f'path={instance}\ntarget=android-35\n')
    (instance/'config.ini').write_text(f'''AvdId={name}
avd.ini.displayname={name}
image.sysdir.1={IMAGE}
tag.id=google_apis
tag.display=Google APIs
abi.type=arm64-v8a
hw.cpu.arch=arm64
hw.ramSize=2048
hw.cpu.ncore=2
hw.lcd.width=780
hw.lcd.height=1688
hw.lcd.density=320
hw.gpu.enabled=yes
hw.gpu.mode=swiftshader_indirect
hw.keyboard=yes
hw.camera.front=none
hw.camera.back=none
hw.sdCard=no
hw.audioInput=no
hw.audioOutput=no
hw.gps=no
hw.battery=yes
disk.dataPartition.size=2048M
disk.cachePartition.size=64M
vm.heapSize=256
showDeviceFrame=no
''')
    os.environ.update(HOME=str(work),ANDROID_HOME=str(sdk),ANDROID_SDK_ROOT=str(sdk),ANDROID_USER_HOME=str(work/'.android'),
        ANDROID_EMULATOR_HOME=str(work/'.android'),ANDROID_AVD_HOME=str(avd),ANDROID_ADB_SERVER_PORT=str(server),
        ADB_SERVER_SOCKET=f'tcp:127.0.0.1:{server}',ADB_LOCAL_TRANSPORT_MAX_PORT='5554',ADB_MDNS_AUTO_CONNECT='0',ADB_MDNS_OPENSCREEN='0',
        JAVA_HOME=str(JDK.parent),TZ='Asia/Bangkok',TMPDIR=str(work))
    for key in ('ADB_VENDOR_KEYS','ANDROID_SERIAL','ANDROID_SDK_HOME'):
        os.environ.pop(key,None)
    (work/'.android').mkdir()
    if name not in run([EMULATOR,'-list-avds']).splitlines(): raise RuntimeError('AVD isolation failed')

def boot():
    global emulator, own_server
    print('Booting', name,port,server,flush=True)
    # A unique server port and unmatched USB selector isolate this run from other ADB clients.
    with open(work/'adb.log','w') as log:
        own_server=sp.Popen([ADB,'-P',str(server),'--one-device',name,'server','nodaemon'],cwd=work,stdout=log,stderr=sp.STDOUT)
    for _ in range(50):
        if own_server.poll() is not None:
            raise RuntimeError('Private ADB server failed to start')
        with socket.socket() as probe:
            if probe.connect_ex(('127.0.0.1',server))==0: break
        time.sleep(.1)
    else: raise RuntimeError('ADB timeout')
    with open(work/'boot.log','w') as f:
        emulator=sp.Popen([EMULATOR,'-avd',name,'-port',str(port),'-no-snapshot','-no-window','-no-audio','-no-boot-anim','-no-metrics',
           '-gpu','swiftshader','-dns-server','127.0.0.1','-http-proxy','http://127.0.0.1:1','-camera-back','none','-camera-front','none',
           '-no-sim'],cwd=work,stdout=f,stderr=sp.STDOUT)

def wait_boot():
    for i in range(100):
        if emulator.poll() is not None:
            raise RuntimeError((work/'boot.log').read_text()[-1300:])
        if adb('shell','getprop','sys.boot_completed',check=False)=='1':
            actual=adb('shell','getprop','ro.boot.qemu.avd_name')
            if actual!=name: raise RuntimeError('Unexpected emulator '+actual)
            print('Ready',actual,flush=True)
            return
        time.sleep(1.5)
    raise RuntimeError('Android boot timeout')

def cleanup():
    for process in (emulator,own_server):
        if process and process.poll() is None:
            process.terminate()
            try: process.wait(timeout=15)
            except sp.TimeoutExpired:
                process.kill()
                process.wait(timeout=8)

def build(html):
    (work/'assets').mkdir()
    shutil.copyfile(html,work/'assets/OA-Lab.html')
    run([BUILD/'aapt2','link','-o','app.apk','--manifest',ROOT/'AndroidManifest.xml','-A','assets','-I',ANDROID])
    (work/'classes').mkdir()
    run([JDK/'javac','--release','11','-classpath',ANDROID,'-d','classes',ROOT/'Demo.java'])
    run([BUILD/'d8','--lib',ANDROID,'--min-api','35','--output','.',*sorted((work/'classes').rglob('*.class'))])
    with zipfile.ZipFile(work/'app.apk','a',compression=zipfile.ZIP_DEFLATED) as z:
        z.write(work/'classes.dex','classes.dex')
    run([BUILD/'zipalign','4','app.apk','aligned.apk'])
    key=secrets.token_hex(16)
    run([JDK/'keytool','-genkeypair','-keystore','temp.p12','-storepass',key,'-keypass',key,'-alias','demo','-keyalg','RSA','-dname','CN=Local Demo','-validity','1'])
    run([BUILD/'apksigner','sign','--ks','temp.p12','--ks-pass','pass:'+key,'--out','demo.apk','aligned.apk'])
    if 'android.permission.INTERNET' in run([BUILD/'aapt','dump','permissions','demo.apk']):
        raise RuntimeError('Unexpected network permission')

def snap(file):
    data=sp.check_output([ADB,'-P',str(server),'-s',f'emulator-{port}','exec-out','screencap','-p'],timeout=10)
    if not data.startswith(b'\x89PNG'): raise RuntimeError('Screenshot failed')
    (out/file).write_bytes(data)

def test():
    if not emulator or emulator.poll() is not None or adb('shell','getprop','ro.boot.qemu.avd_name')!=name:
        raise RuntimeError('Unexpected emulator before test')
    adb('shell','input','keyevent','KEYCODE_WAKEUP')
    adb('shell','wm','dismiss-keyguard',check=False)
    if 'Success' not in adb('install','demo.apk'): raise RuntimeError('APK install failed')
    adb('shell','am','start','-W','-n','local.oalab.webtest/.Demo')
    started=form_open=False
    for i in range(90):
        lines=adb('logcat','-d','-v','raw','-s','OALabLocal:D','AndroidRuntime:E')
        if 'READY' in lines and not started:
            time.sleep(1.4)
            snap('menu.png')
            started=True
        if 'LIFF_FAILED' in lines: raise RuntimeError('Opening simulated LIFF form failed')
        if 'FORM_OPEN' in lines and not form_open:
            time.sleep(.3)
            snap('liff.png')
            form_open=True
        for line in lines.splitlines():
            if line.startswith('RESULT '):
                report=json.loads(line[7:])
                report.update(mode='Local synthetic OA Lab in Android Emulator / system WebView, no LINE app',android=adb('shell','getprop','ro.build.version.release'),timestamp=datetime.datetime.now(datetime.timezone.utc).isoformat(),htmlSha256=hashlib.sha256((work/'assets/OA-Lab.html').read_bytes()).hexdigest())
                time.sleep(.5)
                snap('results.png')
                (out/'report.json').write_text(json.dumps(report,indent=2,ensure_ascii=False)+'\n')
                print(report['pass'],'/ 6',out,flush=True)
                if not form_open or report['pass']!=6 or report['fail']!=0 or len(report['cases'])!=6:
                    raise RuntimeError('One or more checks failed')
                return
        time.sleep(.4)
    snap('timeout.png')
    raise RuntimeError('No results in Android WebView\n'+lines[-1600:])

html=ROOT.parent/'OA-Lab.html'
if not html.is_file(): raise RuntimeError('Missing OA-Lab.html')
out=Path(sys.argv[1] if len(sys.argv)>1 else ROOT/('results-'+datetime.datetime.now().strftime('%Y%m%d-%H%M%S'))).resolve()
out.mkdir()

port,server=ports()
with tempfile.TemporaryDirectory(prefix='oa-lab-') as tmp:
    work=Path(tmp).resolve()
    name='OALab'+str(os.getpid())
    emulator=None
    own_server=None
    try:
        prepare()
        boot()
        build(html)
        wait_boot()
        test()
    except sp.CalledProcessError as e:
        raise SystemExit(e.stdout or 'Local build or ADB command failed') from None
    finally:
        cleanup()

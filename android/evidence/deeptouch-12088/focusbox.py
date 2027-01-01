# kosmos#12088: the bounds of TalkBack's green focus box in a screenshot ("x1 y1 x2 y2 n=<pixels>"), or NONE. Pure Python, no Pillow.
import sys, zlib, struct
def png(p):
    b=open(p,'rb').read(); i=8; data=b''; w=h=0
    while i<len(b):
        n=struct.unpack('>I',b[i:i+4])[0]; t=b[i+4:i+8]; c=b[i+8:i+8+n]
        if t==b"IHDR": w,h,bd,ct=struct.unpack(">IIBB",c[:10])
        if t==b'IDAT': data+=c
        i+=12+n
    raw=zlib.decompress(data); bpp=4 if ct==6 else 3; st=w*bpp; out=[]; prev=bytearray(st); o=0
    for y in range(h):
        f=raw[o]; o+=1; line=bytearray(raw[o:o+st]); o+=st
        for x in range(st):
            a=line[x-bpp] if x>=bpp else 0; up=prev[x]; c=prev[x-bpp] if x>=bpp else 0
            if f==1: line[x]=(line[x]+a)&255
            elif f==2: line[x]=(line[x]+up)&255
            elif f==3: line[x]=(line[x]+(a+up)//2)&255
            elif f==4:
                pp=a+up-c; pa=abs(pp-a); pb=abs(pp-up); pc=abs(pp-c)
                pr=a if pa<=pb and pa<=pc else (up if pb<=pc else c); line[x]=(line[x]+pr)&255
        out.append(bytes(line)); prev=line
    return w,h,bpp,out
w,h,bpp,rows=png(sys.argv[1]); xs=[];ys=[]
for y in range(0,h,2):
    r=rows[y]
    for x in range(0,w,2):
        R,G,B=r[x*bpp],r[x*bpp+1],r[x*bpp+2]
        if G>170 and R<130 and B<110 and G-R>60: xs.append(x); ys.append(y)
print("NONE" if len(xs)<40 else "%d %d %d %d n=%d"%(min(xs),min(ys),max(xs),max(ys),len(xs)))

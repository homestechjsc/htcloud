// Khai báo tạm trú: nhập thông tin khách và xuất theo mẫu Bộ Công an
(() => {
  const TEMPLATE = "UEsDBBQAAAAIAPI+mV0fFsvaawEAAJwFAAATAAAAW0NvbnRlbnRfVHlwZXNdLnhtbLWU204DIRCGX2XDrdml9cIY020vrF5qE+sDIMx2STmFoae3F1jrYa1J1fYKmH+Y758hYTTZalWswaO0pibDakAKMNwKaRY1eZ7fl9ekwMCMYMoaqMkOkEzGo/nOARbxrsGatCG4G0qRt6AZVtaBiUpjvWYhHv2COsaXbAH0cjC4otyaACaUIdUg49EUGrZSobjt4ql0TZhzSnIWoi0ai5HibhvFzmU60yPurY3omSnfjFQeVM7BVjq86AOiionwGAfjpYBfIWzTSA7C8pWOVyp0HpjAFiBoVeW10kyaDjpjPjwwHavSraIb65cv1i6rrP3VwL5Hbj2UzkfVBwn4DRgtzqKKNCX+D9nrGdIoBYij6LH0SeF8hcHq4xrPqSelf33u9KB5/9NrZxFpXoZnNIJhpw5MIrrolDOiudUpehC+107b+lqrqWeb+IX1eaILI/1IGab0c029ZR7EU/CJeXD4nxPeZ0Dz7zp+BVBLAwQUAAAACADyPpld0z2TxfQAAADdAgAACwAAAF9yZWxzLy5yZWxzrZLBSgMxEIZfJcy9m20VEWnaiwi9idQHGJPp7rKbTEimun17Q0GxUtceekzyz5cvP1muRz+od0q542BgXtWgKFh2XWgMvG6fZvegsmBwOHAgAwfKsF4tX2hAKSO57WJWhRGygVYkPmidbUsec8WRQjnZcfIoZZkaHdH22JBe1PWdTj8ZcMpUG2cgbdwc1PYQ6RI273adpUe2e09BzlzxK1HImBoSA+OgPzj1b8x9VaCgz7ssLnf5+53ak6BDQW050SymMp2kK61+6zi2z2U7HxNTQjfXLIdGoeDITSthjFNGt9c0svss7P+p6Jj5UtIn33L1CVBLAwQUAAAACADyPpldmlvCcgQBAAB4AQAADwAAAHhsL3dvcmtib29rLnhtbI1QvUrEQBB+lWF7b6OFSEhy4NkcKFrZr5tJsmR/wu7GsxR8AcHK0trWKodY5F4kvoCvcJsLQUur+YZvvh/mZ/uVLB+UhHu0ThidkuNFRAA1N7nQZUpaXxydkWWWbIyt74ypIVxrF9uUVN43MaWOV6iYW5gGdeAKYxXzYbUlNUUhOF4Y3irUnp5E0Sm1KJkPSa4SjSOT23+8XGOR5a5C9EpOVooJTbJkbHUrcON+S44r0Cyhf7iDdJ6gmcKUXA3dewu7592TLqHuP8EP3ZsCb/sOvh9f4HzYvsKq/wgsI3BQrvPwIwI2FgHYdR7wGDS7cyb5jYWilXIV4LW+NGxSjFdzv2wPUEsDBBQAAAAIAPI+mV2BYpKi1gAAADQCAAAaAAAAeGwvX3JlbHMvd29ya2Jvb2sueG1sLnJlbHOtkc9qwzAMh1/F6L446WCMUbeXMei1fx5A2EocmtjG0trl7Ws2VlIoY4eehGT0/T6s5fprHNSJMvcxGGiqGhQFG10fOgOH/cfTKygWDA6HGMjARAzr1XJLA0pZYd8nVoUR2IAXSW9as/U0IlcxUSgvbcwjSmlzpxPaI3akF3X9ovOcAbdMtXEG8sY1oPZTov+wY9v2lt6j/RwpyJ0IfY75yJ5IChRzR2LgOmL9XZqqUEHfl1k8UoZlGspfXk1++r/inx8a7zGT20kuh55bzMe/Mvrm2qsLUEsDBBQAAAAIAPI+mV1l8ynB/QAAAJ8BAAARAAAAZG9jUHJvcHMvY29yZS54bWxtkE1Ow0AMRq8ymn3jBCSEoiTdsAMkpHbBduRxkxGZH824pD1Or1EWLHoSTsAVSCMISHRlWd/zk+3Pt/dqubO9eKWYjHe1LLJcCnLotXFtLbe8WdxKkVg5rXrvqJZ7SnLZVBhK9JGeog8U2VASo8elEkMtO+ZQAiTsyKqUjYQbw42PVvHYxhaCwhfVElzl+Q1YYqUVKzgLF2E2ym+lxlkZtrGfBBqBerLkOEGRFfDLMkWbLg5MyR/SGt4Huoj+hDO9S2YGh2HIhusJHfcv4PnxYTWdujDu/Ckk2VQaSzbcU3OnXCdWpwN24r6byvrjeLBiHU/HCmasgn8fbb4AUEsDBBQAAAAIAPI+mV2pAmmDnQAAAPUAAAAQAAAAZG9jUHJvcHMvYXBwLnhtbJ3OQQrCMBQE0KuE7G2qC5HStBsP4ELch+SnDTQ/Ifkt7dlceCSvYETQvcthhsc874+2X/3EFkjZBZR8X9WcAepgHA6Sz2R3J84yKTRqCgiSb5B537WXFCIkcpBZATA3C0k+EsVGiKxH8CpXZYGltCF5RSWmQQRrnYZz0LMHJHGo66MwQb+1fLtuseAf718MVgI0YHbxe5B3rfjd7V5QSwMEFAAAAAgA8j6ZXWFKTzKcAAAA8wAAABMAAABkb2NQcm9wcy9jdXN0b20ueG1snc5BCsIwEAXQq4Ts21QXIqVpNx7AhbgP6bQNNJmQmRZ7NhceySsYEXTv8vM/j/+8P5ru5mexQiKHQctdWUkBwWLvwqjlwkNxlILYhN7MGEDLDUh2bXNOGCGxAxIZCFSvrOXEHGulyE7gDZV5EXI5YPKGc0yjwmFwFk5oFw+B1b6qDqpH+9boetlixj/ev5hdiNEX8XtPto36nW1fUEsDBBQAAAAIAPI+mV11nbXTagIAAB4KAAAYAAAAeGwvd29ya3NoZWV0cy9zaGVldDEueG1sjZbLcpswFIZfhdG+FsI2vgyQSeI4dq52F+2agjBMAHkkOSTPlkUfqa9QcXON0BRtbMDff8Dn02H05+u3c/WRpcY7piwhuQvQyAQGzgMSJvnBBScefZuDK88pCH1jMcbcEHjOltQFMefHJYQsiHHmsxE54lz8FhGa+Vyc0gMkUZQEeEWCU4ZzDi3TtCHFqc/FrVicHBmoq+nUYkeK/bB6hCytS2V+kgPPCRNRvXx6g+LIBddouR8DA3pOBf9IcMEujo3yn/wi5K082YYuMCsW9uB1dfMdNUIc+aeUfyfFBieHmIsmTatMQFJWfRpZUrYOGJn/UX0XSchjFyxGaGLalqCDE+Mk+1lfFgDjnykuj+BFAaspYJ0LKKKXgXETGOsGJk1gohuYNoGpbsBuArZuYNYEZrqBeROY6wYWTWChG0Bma9LUjpzlI+1Iqxtp+0atcKRtHLXKkbZz1EpH2tZRqx1pe0eteKRtHrXq0ZB7WI9mNccrn/ueQ0lh0Gr0ygGemG3qPNLiRRKUxHU5ndUMiqtMXH33TAe+lzUb4qZPoC5x2yesLrHqE+MucdcnJl1i3SemXeK+T9hdYtMnZl1i2yfmXeKhTyy6xKOiY1JTnxSI1NVnBSK19UWBSH19VSBSY3cKROrsXoH8ay0Uq+285Kx6ydn/WXJWVWx8WUyycKNAJA23CkTysOojluThToFIHtYKRPJwP3yjzTCyVSCSzQcFItl8HEaeFIgk/Hn4cV8UiDRur8PIToFIi2GvQObS4oMX775YbJwwXRPCMS33LSk++MHnivqF2OMZdJmIXRDdhla9ETrv9Ly/UEsDBBQAAAAIAPI+mV0tnv0txQAAALYBAAAjAAAAeGwvd29ya3NoZWV0cy9fcmVscy9zaGVldDEueG1sLnJlbHOtkM3KAjEMRV+lZG8740JErG7kA7eiDxDazA9Of2j6jfr2VgRxwIULl7mXnByy3l7dIEZK3AevoZYVCPIm2N63Gk7Hv9kSBGf0FofgScONGLab9YEGzGWFuz6yKAzPGrqc40opNh05ZBki+dI0ITnMZUytimjO2JKaV9VCpXcGTJlibzWkva1BHG+RvmGHpukN7YL5d+TzhxPKBPeouDAxtZQ1SPkKa1l4oD5rzH+pMbphl/BSPjwRsc/sva/l+HRSk39v7lBLAwQUAAAACADyPpldAdix0xICAAB8BwAADQAAAHhsL3N0eWxlcy54bWzNVUtu2zAQvQrBfUNLSYOgkBQgRgV040XjRbeUNJII8COQdCLnal30SL1C+ZFtRTXaJm2BrEi+mTfzRpyhvn/9lt2OgqMH0IYpmePkYoURyFo1THY53tn23Q2+LTJj9xzuewCLnL80Oe6tHT4QYuoeBDUXagDpLK3Sglp31B0xgwbaGE8SnKSr1TURlElcZHInSmENqtVO2hy7lKTIWiVP0BWOgMv8hB4od8qS4CWpgAisKWeVZgEl0XfBSBeMLRNg0AYe0WclqPyZyTzyenr1S/oZvWExjs44P5Z+iSNQZAO1FrQs3QFN++1+gBxLJWGKExx/495puk/S9y9gGMVZ43V0a8WVRrqrclyWdzfr9ccrjCw7XRuZBTmGD4srrFK6ca11KC3FB6jIOLTW8zXr+rCxavBLpaxVwu8aRjslKQ9ZDrRn9NCVObY9i7cRYy1RH3iJTVmW8NmU08aVUwPn957ypT3WlLiaxhbFlv7UhM/ir3Xa+kBzWgwy41+f4dNh4PvNTlSgyzBQPs08anAoVcyPxvaU7B+FKjLXrZ0UIC3qlWZPzsE3ce0A0Ng/GJbVc8QXOrYvFXC5FOAbxxvSg8GdgyFegjclk+kuIH8p+1HTYQtjTP66GtJlDW9XavKfpbpReyM6/0QTmUZxNtjPxvqIIv+K53jjhfLZvFU7xt1beG7UXdBmbBe/OHL6jRY/AFBLAwQUAAAACADyPpld2rTl/50BAAAJGAAAEAAAAHhsL2NvbW1lbnRzMS54bWzt2DFOwzAUBuC9EnewvLdOGRCKklaitFAoUCRY2NzEbSIldmS7VeEKLKyMHACxtwMLF8kJuAKvTdrSig3w5PG95zz/+bLlc/7uNadpgiZMqlhwH9drDkaMByKM+cjHtzed6iFGSlMe0kRw5uN7pnCzsVfxApGmjGuFYAFXPo60zlxCVBCxlKqayBiHyVDIlGoo5YioTDIaqogxnSZk33EOSEpjjmEbQh4d60hItSygDN2iUax3w19d0L5rJWIcemS1tbiSfL9z9UK9WOlViLKFJBv6+KiOUfFAF9I4uDwExzSb6nW1zP43sTcrYansy60GtNQDmtAEvhokI7tD2RGQfDlv0SQeyHj3kEd2d3p6kdtVGQ3gU0MsxeSE4UYVDfLZm0aDcT5/DhCP8tlrVqmij6d8/sgjFOazFz5CCwePbFGA+OYKmG2kPFLq/oh9bLHNYbcttjnsjsU2h31isc1hn1psc9hdi20O+8xim8M+t9jmsHsW2xz2hcU2h31psc1hX1lsc9h9i20O+9pim8NuWez/w15X5R/uda0aX1BLAwQUAAAACADyPpldjYE9XwcDAAApKwAAGwAAAHhsL2RyYXdpbmdzL3ZtbERyYXdpbmcxLnZtbO2Zy46bMBSG95X6DhbdBgWTOzNEqqaaXVuprdTliICZeMb4ROAwpE9fY0JqRm3VisgLy0gJyOfi85tPWeS/bQqG5IdXUR17x5JHVbonRVL5BU1LqCAXfgpFVBfMO+fB3/Igz2lKzre+ovmHCtKkhHnbt28QuoWo2icHwpITHAWqZUzEHsmo6OIqg2ZFchjEUJaIJPawh6Zdm+mgT7dWd0vidCCIZrH30ATyehBhEHooBSiziv4gsRfiZRBM1LeHZJ+D3EXlHBKxj71iwrpg2SWy7taQy4RyI1HCM0FPQHklTkw2LaggZT+eymm7occyySjhQk0Gz7En2i1T4Jykop009kr59EuXJmKgSimSb0oeQVf2biDvPMUBKioo8CjZVcCOgtz88CnPSBPhG1TTiu4oo+IU7WmWEe6hnDKWAoNS9svlRXA7nhRFRAGZbJgcBWi623ykCkKtQhMtZ83gBQFXSs+tdyxJn2XjXZUeS5Kp0OuDenUoHDgZJAkJww6aXmhRgZ/R9uikWj9hImonvWmXcyp8dWS+AL8tiy5syU4ZrfsebUyW0kceMZLrM00v+/UrTXTH2vf4QXKIPu+e5Mbf1KCfQBCtfRN9hJp8p2J/RxirLi1V6KvE7w+h9zzdQ7kNJwgvJiiYIPk0n6AZVjd8O72k6EVS8r18I9v7hFVE5fQrWtYXeNkGbbB90NbvJCAF36re5+devq52yOVvmQwdkxYzOdOZXBhhMhzP5MwxaTGTc53JpREmZ+OZnDsmLWZyoTO5MsLkfDyTC8ekxUwudSbXRphcjGdy6Zi0mMmVzuTGCJPL8UyuHJMWM7nWmcSBEShX46FcOygthnIzgBIbgXI9HsqNg9JiKNsfR43K0AiVm/FU4sBhaTOWeIDlzMxf58EVuHSGjtVcDhwdbMjSuYKng52pYzWXA1cHm7F18BV8HeyMHau5HDg72Iy1g6/g7WBn7ljN5cDdwWbsHXwFfwc7g8dqLgcODzZj8eAreDzYmTxWczlwebAZmwf/t88jwwXb/gRQSwMEFAAAAAgA8j6ZXXbL2F0nAwAA0BoAABQAAAB4bC9zaGFyZWRTdHJpbmdzLnhtbO1Y3WvTUBR/96845GFs0u3WiR90bQZWtoFuVBbB1zSJuWHJTc29KauvPoiI4PBJZLBSfHGMzQ8QEsSHlP4f+U88N6lj1U4mg5nZBpo055577jn3l/N1q8vbngttK+COz2rKtYWyAhYzfNNhdk15qK3M31aAC52Zuuszq6Z0LK7AslrlXABOZbymUCFaFUK4QS1P5wt+y2I48tgPPF3ga2AT3gos3eTUsoTnksVy+SbxdIcpYPghEzXl+i0FQuY8Ca36MQGXcNSqUDc1rUqEWiXyVf7MSpCvXDHPs3YmqBHIRxOIfPCn0NZd3IRFJScEKz4TOa2uu04zcLIBcjwx24IKb+kG7gyuw62gbSnqWhq/gnayByL5wEDyi3zWRSpv+K4fQGA3a8oKXmW8zmnW7NW5EVsuESIbdrLXKYGgSZfZJWD9Zx5wh9EpOAUAZ9VJ43cOOsvBFJBCAHLfT6OuA7aTRu87INJ4dwpLAWDRZDY5AcqVKSj/HpTNNN6ZMFBEbnR/B+P2c4ZJNQsXl61IGwY5Y3AEIkiiaYQrACZaGr9glGiNCfCi4qPxIEyjA0bWwo708ykkBYCkQQdHmGSYTR4lvSkiBUCk/zqNX+pgUAxdeMc2BmuB72KKTQGw0RCUXdnH6AzcwVGYJ/pZLNP2gckTgbkJyPritG3o7+CHyoYbcemqt+QbmP4Jc/5/IIsPStagtmjyidlA4B719QmARajrabQfgpnGh+DKligcdSahzrhiafRM2E7jN16WNA7BSLANkSNb+E1jbPo4Y4ulcSJMk3ge6eA1jmPcjHrSNdDvky76CKapCtTr9bslqK9v4B01eiszFkaBsASrJw57tijOO02LO2l0KKAZ4mwDGMUSsQVMyoAxx0YumnVmyb9pq/2sdjIXL6GIqOsN/4/k3T+KXU962KsOubMzRtmwfjVyJEZG/sLmEgbO3F6p7D7cAJrXyVJi1POlTl9QcyP5jJRBl0EbFwKa7KECQz22k97ZsAZJorTieRXOM8LQBEmXTPOeN2+aY1nHSd/IYXN/CaKnscOQP9uwRubfRHr3WT7Di3snnAv1B1BLAQIUAxQAAAAIAPI+mV0fFsvaawEAAJwFAAATAAAAAAAAAAAAAACAAQAAAABbQ29udGVudF9UeXBlc10ueG1sUEsBAhQDFAAAAAgA8j6ZXdM9k8X0AAAA3QIAAAsAAAAAAAAAAAAAAIABnAEAAF9yZWxzLy5yZWxzUEsBAhQDFAAAAAgA8j6ZXZpbwnIEAQAAeAEAAA8AAAAAAAAAAAAAAIABuQIAAHhsL3dvcmtib29rLnhtbFBLAQIUAxQAAAAIAPI+mV2BYpKi1gAAADQCAAAaAAAAAAAAAAAAAACAAeoDAAB4bC9fcmVscy93b3JrYm9vay54bWwucmVsc1BLAQIUAxQAAAAIAPI+mV1l8ynB/QAAAJ8BAAARAAAAAAAAAAAAAACAAfgEAABkb2NQcm9wcy9jb3JlLnhtbFBLAQIUAxQAAAAIAPI+mV2pAmmDnQAAAPUAAAAQAAAAAAAAAAAAAACAASQGAABkb2NQcm9wcy9hcHAueG1sUEsBAhQDFAAAAAgA8j6ZXWFKTzKcAAAA8wAAABMAAAAAAAAAAAAAAIAB7wYAAGRvY1Byb3BzL2N1c3RvbS54bWxQSwECFAMUAAAACADyPplddZ2102oCAAAeCgAAGAAAAAAAAAAAAAAAgAG8BwAAeGwvd29ya3NoZWV0cy9zaGVldDEueG1sUEsBAhQDFAAAAAgA8j6ZXS2e/S3FAAAAtgEAACMAAAAAAAAAAAAAAIABXAoAAHhsL3dvcmtzaGVldHMvX3JlbHMvc2hlZXQxLnhtbC5yZWxzUEsBAhQDFAAAAAgA8j6ZXQHYsdMSAgAAfAcAAA0AAAAAAAAAAAAAAIABYgsAAHhsL3N0eWxlcy54bWxQSwECFAMUAAAACADyPpld2rTl/50BAAAJGAAAEAAAAAAAAAAAAAAAgAGfDQAAeGwvY29tbWVudHMxLnhtbFBLAQIUAxQAAAAIAPI+mV2NgT1fBwMAACkrAAAbAAAAAAAAAAAAAACAAWoPAAB4bC9kcmF3aW5ncy92bWxEcmF3aW5nMS52bWxQSwECFAMUAAAACADyPplddsvYXScDAADQGgAAFAAAAAAAAAAAAAAAgAGqEgAAeGwvc2hhcmVkU3RyaW5ncy54bWxQSwUGAAAAAA0ADQBYAwAAAxYAAAAA";
  const STYLES = {"A": 4, "B": 5, "C": 5, "D": 5, "E": 5, "F": 5, "G": 5, "H": 5, "I": 5, "J": 5, "K": 5, "L": 5, "M": 5, "N": 5, "O": 5, "P": 5, "Q": 5};
  const HEAD = ["STT","Họ và tên (*)","Ngày, tháng, năm sinh (*)","Giới tính (*)","Loại giấy tờ (*)","Tên giấy tờ (*)","Số giấy tờ (*)","Số điện thoại","Loại cư trú (*)","Tỉnh/TP (*)","Quận/Huyện (*)","Phường/Xã (*)","Địa chỉ chi tiết (*)","Thời gian lưu trú (từ ngày) (*)","Thời gian lưu trú (đến ngày)","Lý do lưu trú (*)","Tên phòng / Khoa (*)"];
  const FIELDS = [
    ["name","Họ và tên *"], ["dob","Ngày sinh *","date"], ["gender","Giới tính *",["","Nam","Nữ"]],
    ["idType","Loại giấy tờ *",["","CCCD","CMND","Hộ chiếu","Giấy tờ khác"]], ["idName","Tên giấy tờ (nếu là giấy tờ khác)"], ["idNo","Số giấy tờ *"],
    ["phone","Số điện thoại"], ["resType","Loại cư trú *",["","Thường trú","Tạm trú","Địa chỉ khác"]],
    ["province","Tỉnh/TP *"], ["district","Quận/Huyện"], ["ward","Phường/Xã *"], ["address","Địa chỉ chi tiết *"],
    ["to","Lưu trú đến","datetime-local"], ["reason","Lý do lưu trú *"]
  ];
  const REQUIRED = ["name","dob","gender","idType","idNo","resType","province","ward","address","reason"];
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]);
  const p2 = (n) => String(n).padStart(2, "0");
  const dmy = (d) => d ? d.split("-").reverse().join("/") : "";
  const stamp = (t) => { if (!t) return ""; const d = new Date(t); return `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`; };
  const today = () => new Date().toLocaleDateString("sv-SE");
  let range = { from: today(), to: today() };

  // Mỗi lượt ở (đang ở hoặc đã trả) giữ một danh sách khách trong trường "declaration"
  function stays() {
    const st = window.state || {};
    const start = new Date(range.from + "T00:00:00").getTime();
    const end = new Date(range.to + "T23:59:59").getTime();
    const live = Object.entries(st.rooms || {}).filter(([, r]) => r.status === "occupied" && r.currentStay)
      .map(([id, r]) => ({ path: `pms/rooms/${id}/currentStay`, room: r.number, s: r.currentStay, out: 0 }));
    const done = Object.entries(st.invoices || {}).map(([id, i]) => ({ path: `pms/invoices/${id}`, room: i.roomNumber, s: i, out: i.checkoutAt }));
    return [...live, ...done].filter((x) => x.s.checkInAt <= end && (!x.out || x.out >= start))
      .sort((a, b) => String(a.room).localeCompare(String(b.room)));
  }
  function people(x) {
    if (x.s.declaration?.length) return x.s.declaration;
    const idNo = x.s.cccd || "";
    return [{ name: x.s.guestName || "", phone: x.s.phone || "", idNo, idType: /^\d{12}$/.test(idNo) ? "CCCD" : "" }];
  }
  const missing = (p) => REQUIRED.filter((k) => !String(p[k] || "").trim()).concat(p.idType === "Giấy tờ khác" && !p.idName ? ["idName"] : []);
  const records = () => stays().flatMap((x) => people(x).map((p) => ({ x, p })));
  const values = ({ x, p }, i) => [i + 1, p.name, dmy(p.dob), p.gender, p.idType, p.idName, p.idNo, p.phone, p.resType, p.province, p.district, p.ward, p.address,
    stamp(x.s.checkInAt), stamp(x.out || p.to), p.reason, x.room].map((v) => String(v ?? ""));

  function render() {
    const box = document.getElementById("report-selected-output");
    const list = records();
    const bad = list.filter((r) => missing(r.p).length).length;
    document.getElementById("report-detail-meta").textContent = `${list.length} khách • ${bad} khách còn thiếu thông tin`;
    const btn = "px-3 py-2 rounded-lg text-xs font-bold";
    let n = 0;
    box.innerHTML = `
      <div class="flex flex-wrap items-center gap-2 p-3 border-b border-[#DCE8F3] text-xs">
        <span class="font-semibold">Lưu trú từ</span><input type="date" id="pol-from" value="${range.from}" class="px-2 py-1.5 border rounded-lg" />
        <span>đến</span><input type="date" id="pol-to" value="${range.to}" class="px-2 py-1.5 border rounded-lg" />
        <span class="flex-1"></span>
        <button type="button" onclick="exportGuestList()" class="${btn} bg-[#F2F7FC] text-[#082C62]"><i class="fa-solid fa-file-excel mr-1"></i>Excel danh sách</button>
        <button type="button" onclick="exportPoliceTemplate()" class="${btn} bg-[#082C62] text-white"><i class="fa-solid fa-shield-halved mr-1"></i>Xuất mẫu Bộ Công an</button>
      </div>
      <div class="overflow-x-auto"><table class="w-full text-sm text-left"><thead class="bg-[#F2F7FC] text-xs text-slate-500 uppercase"><tr>${["Phòng","Khách","Số giấy tờ","Nhận phòng","Tình trạng hồ sơ",""].map((h) => `<th class="px-4 py-3">${h}</th>`).join("")}</tr></thead>
      <tbody class="divide-y divide-[#DCE8F3]">${stays().map((x, i) => people(x).map((p) => { n++; const m = missing(p).length; return `<tr>
        <td class="px-4 py-3 font-bold">${esc(x.room)}</td><td class="px-4 py-3">${esc(p.name)}</td><td class="px-4 py-3">${esc(p.idNo || "-")}</td>
        <td class="px-4 py-3 whitespace-nowrap">${stamp(x.s.checkInAt)}</td>
        <td class="px-4 py-3 text-xs font-semibold ${m ? "text-amber-700" : "text-emerald-700"}">${m ? `Thiếu ${m} mục` : "Đủ thông tin"}</td>
        <td class="px-4 py-3 text-right"><button type="button" onclick="editDeclaration(${i})" class="text-[#0876C9] text-xs font-bold">Bổ sung</button></td></tr>`; }).join("")).join("") || `<tr><td colspan="6" class="px-4 py-10 text-center text-slate-400">Không có khách lưu trú trong khoảng này</td></tr>`}</tbody></table></div>`;
    for (const k of ["from", "to"]) document.getElementById(`pol-${k}`).onchange = (e) => { range[k] = e.target.value || today(); render(); };
  }

  const form = (p) => `<fieldset class="pol-person border border-[#DCE8F3] rounded-xl p-3 grid grid-cols-2 gap-2">${FIELDS.map(([k, label, type]) => `<label class="text-xs font-semibold text-slate-600">${label}${Array.isArray(type)
    ? `<select data-k="${k}" class="w-full mt-1 px-2 py-2 border rounded-lg">${type.map((o) => `<option ${o === (p[k] || "") ? "selected" : ""}>${o}</option>`).join("")}</select>`
    : `<input data-k="${k}" type="${type || "text"}" value="${esc(p[k])}" class="w-full mt-1 px-2 py-2 border rounded-lg" />`}</label>`).join("")}</fieldset>`;

  window.editDeclaration = (i) => {
    const x = stays()[i];
    window.openModal(`Khai báo tạm trú • P.${esc(x.room)}`, `
      <form id="pol-form" class="space-y-3">
        <div id="pol-people" class="space-y-3">${people(x).map(form).join("")}</div>
        <div class="flex justify-between gap-2">
          <button type="button" id="pol-add" class="px-3 py-2 rounded-lg bg-[#F2F7FC] text-xs font-bold">+ Khách cùng phòng</button>
          <button type="submit" class="px-5 py-2 rounded-lg bg-[#0876C9] text-white text-xs font-bold">Lưu</button>
        </div>
      </form>`);
    document.getElementById("pol-add").onclick = () => document.getElementById("pol-people").insertAdjacentHTML("beforeend", form({}));
    document.getElementById("pol-form").onsubmit = async (e) => {
      e.preventDefault();
      const list = [...document.querySelectorAll(".pol-person")]
        .map((f) => Object.fromEntries([...f.querySelectorAll("[data-k]")].map((el) => [el.dataset.k, el.value.trim()])))
        .filter((p) => p.name);
      try {
        await window.saveDeclaration(x.path, list);
        x.s.declaration = list;
        window.closeModal(); render();
      } catch (err) { alert("Không lưu được: " + err.message); }
    };
  };

  const ready = () => {
    const list = records();
    if (!list.length) { alert("Không có khách để xuất"); return null; }
    const bad = list.filter((r) => missing(r.p).length).length;
    return !bad || confirm(`${bad} khách còn thiếu thông tin bắt buộc. Vẫn xuất file?`) ? list : null;
  };

  window.exportGuestList = () => {
    const list = records();
    if (!list.length) return alert("Không có khách để xuất");
    const ws = XLSX.utils.aoa_to_sheet([HEAD, ...list.map(values)]);
    ws["!cols"] = HEAD.map((h, i) => ({ wch: i ? 22 : 6 }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Khach tam tru");
    XLSX.writeFile(wb, `danh-sach-tam-tru_${range.from}_${range.to}.xlsx`);
  };

  async function buildTemplate(rows) {
    const zip = await JSZip.loadAsync(TEMPLATE, { base64: true });
    const path = "xl/worksheets/sheet1.xml";
    const xmlText = (v) => esc(v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ""));
    const body = rows.map((vals, i) => `<row r="${i + 3}">${vals.map((v, c) => { const col = String.fromCharCode(65 + c); return `<c r="${col}${i + 3}" s="${STYLES[col] || 0}" t="inlineStr"><is><t>${xmlText(v)}</t></is></c>`; }).join("")}</row>`).join("");
    const sheet = (await zip.file(path).async("string"))
      .replace("</sheetData>", () => body + "</sheetData>")
      .replace(/<dimension ref="[^"]*"\/>/, `<dimension ref="A1:Q${rows.length + 2}"/>`);
    zip.file(path, sheet);
    return zip;
  }
  window.exportPoliceTemplate = async () => {
    const list = ready();
    if (!list) return;
    const zip = await buildTemplate(list.map(values));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(await zip.generateAsync({ type: "blob", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    a.download = `Mau_dang_ky_tam_tru_${range.from}_${range.to}.xlsx`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  if (typeof module !== "undefined") { module.exports = buildTemplate; return; }
  const open = window.openReportDetail;
  window.openReportDetail = (key) => {
    open(key);
    const police = key === "police_declare";
    // Báo cáo này có nút xuất riêng nên ẩn ô lọc, CSV và nút In chung
    document.querySelectorAll('#report-detail-search, #report-detail-view button[onclick="exportReportDetailCSV()"], #report-detail-view button[onclick="window.print()"]')
      .forEach((el) => el.classList.toggle("hidden", police));
    if (police) render();
  };
})();
